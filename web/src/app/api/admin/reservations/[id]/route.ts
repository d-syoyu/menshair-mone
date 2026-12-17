// src/app/api/admin/reservations/[id]/route.ts
// MONË - Reservation Edit API (Admin)

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { z } from "zod";
import { getJstTimeString, getJstWeekday, parseLocalDate } from "@/lib/date-utils";
import {
  sendReservationChangeEmail,
  sendReservationCancellationEmail,
  sendAdminCancellationEmail
} from "@/lib/email";
import { syncReservationToSb, withdrawReservationFromSb } from "@/lib/sb-hub-sync";

// DB Menuの型定義
interface DbMenu {
  id: string;
  name: string;
  price: number;
  duration: number;
  lastBookingTime: string;
  categoryId: string;
  category: {
    id: string;
    name: string;
  };
}

interface RouteParams {
  params: Promise<{ id: string }>;
}

// 予約更新スキーマ
const updateReservationSchema = z.object({
  menuIds: z.array(z.string()).min(1, "メニューを1つ以上選択してください").optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日付の形式が正しくありません").optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "時間の形式が正しくありません").optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "時間の形式が正しくありません").optional(),
  note: z.string().optional().nullable(),
  status: z.enum(["CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"]).optional(),
  couponCode: z.string().max(50, "クーポンコードは50文字以内で入力してください").optional().nullable(),
});

// 時間を分に変換
const timeToMinutes = (time: string): number => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

// 分を時間文字列に変換
const minutesToTime = (minutes: number): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

// クーポン検証（予約時点。利用回数の更新は会計時に実施）
async function validateCouponForReservation({
  code,
  subtotal,
  customerId,
  menuIds = [],
  categories = [],
  weekday,
  time,
}: {
  code: string;
  subtotal: number;
  customerId?: string;
  menuIds?: string[];
  categories?: string[];
  weekday?: number;
  time?: string;
}) {
  const normalizedCode = code.toUpperCase();
  const coupon = await prisma.coupon.findUnique({
    where: { code: normalizedCode },
  });

  if (!coupon) {
    throw new Error("クーポンが見つかりません");
  }

  const now = new Date();
  const currentWeekday = typeof weekday === "number" ? weekday : getJstWeekday(now);
  const currentTime = time || getJstTimeString(now);
  if (!coupon.isActive) {
    throw new Error("このクーポンは現在無効です");
  }
  if (now < coupon.validFrom) {
    throw new Error("このクーポンはまだ利用開始前です");
  }
  if (now > coupon.validUntil) {
    throw new Error("このクーポンの有効期限が切れています");
  }
  if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
    throw new Error("このクーポンは利用上限に達しています");
  }
  if (coupon.minimumAmount !== null && subtotal < coupon.minimumAmount) {
    throw new Error(`このクーポンは¥${coupon.minimumAmount.toLocaleString()}以上のご利用で適用できます`);
  }
  if (coupon.applicableMenuIds.length > 0 && !menuIds.every((id) => coupon.applicableMenuIds.includes(id))) {
    throw new Error("対象メニューにのみ利用できます");
  }
  if (coupon.applicableCategoryIds.length > 0 && !categories.every((c) => coupon.applicableCategoryIds.includes(c))) {
    throw new Error("対象カテゴリにのみ利用できます");
  }
  if (coupon.applicableWeekdays.length > 0 && !coupon.applicableWeekdays.includes(currentWeekday)) {
    throw new Error("利用できない曜日です");
  }
  if (coupon.startTime && coupon.endTime) {
    if (currentTime < coupon.startTime || currentTime > coupon.endTime) {
      throw new Error(`利用可能時間は${coupon.startTime}〜${coupon.endTime}です`);
    }
  }
  if (customerId && coupon.usageLimitPerCustomer !== null) {
    const usageCount = await prisma.couponUsage.count({
      where: { couponId: coupon.id, customerId },
    });
    if (usageCount >= coupon.usageLimitPerCustomer) {
      throw new Error("このお客様はクーポンの利用上限に達しています");
    }
  }
  if (customerId && coupon.onlyFirstTime) {
    const saleCount = await prisma.sale.count({ where: { userId: customerId, paymentStatus: "PAID" } });
    if (saleCount > 0) {
      throw new Error("初回来店限定のクーポンです");
    }
  }
  if (customerId && coupon.onlyReturning) {
    const saleCount = await prisma.sale.count({ where: { userId: customerId, paymentStatus: "PAID" } });
    if (saleCount === 0) {
      throw new Error("リピーター限定のクーポンです");
    }
  }

  const discount =
    coupon.type === "PERCENTAGE"
      ? Math.floor((subtotal * coupon.value) / 100)
      : Math.min(coupon.value, subtotal);

  return { coupon, discount };
}

// GET /api/admin/reservations/[id] - 予約詳細取得
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth();

    if (!session?.user || session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }

    const { id } = await params;

    const reservation = await prisma.reservation.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
        coupon: {
          select: {
            id: true,
            code: true,
            name: true,
            type: true,
            value: true,
          },
        },
        items: {
          orderBy: { orderIndex: "asc" },
        },
      },
    });

    if (!reservation) {
      return NextResponse.json(
        { error: "予約が見つかりません" },
        { status: 404 }
      );
    }

    return NextResponse.json(reservation);
  } catch (error) {
    console.error("Get reservation error:", error);
    return NextResponse.json(
      { error: "予約情報の取得に失敗しました" },
      { status: 500 }
    );
  }
}

// DELETE /api/admin/reservations/[id] - 予約削除
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth();

    if (!session?.user || session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }

    const { id } = await params;

    // SB連携：行を消す前に、SOGAにある予約を取り消す。取り消せない時は消さない（SBに残ったままになるため）。
    const sbRow = await prisma.reservation.findUnique({ where: { id }, select: { sbVersion: true, sbState: true } });
    if (sbRow && !(await withdrawReservationFromSb(id, sbRow.sbVersion, sbRow.sbState))) {
      return NextResponse.json(
        { error: "SB連携の予約を取り消せなかったため、削除していません。少し時間をおいてもう一度お試しください" },
        { status: 503 }
      );
    }

    // トランザクションで予約とアイテムを削除
    // 存在確認もトランザクション内で行い、TOCTOU競合を防止
    await prisma.$transaction(async (tx) => {
      // 予約が存在するか確認（トランザクション内で実行）
      const existingReservation = await tx.reservation.findUnique({
        where: { id },
      });

      if (!existingReservation) {
        throw new Error("RESERVATION_NOT_FOUND");
      }

      // 予約アイテムを削除
      await tx.reservationItem.deleteMany({
        where: { reservationId: id },
      });

      // 予約を削除
      await tx.reservation.delete({
        where: { id },
      });
    });

    return NextResponse.json({ success: true, message: "予約を削除しました" });
  } catch (error) {
    // 予約が見つからない場合は404を返す
    if (error instanceof Error && error.message === "RESERVATION_NOT_FOUND") {
      return NextResponse.json(
        { error: "予約が見つかりません" },
        { status: 404 }
      );
    }

    // Prisma P2025エラー（レコードが見つからない）の場合も404を返す
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2025"
    ) {
      return NextResponse.json(
        { error: "予約が見つかりません（既に削除されています）" },
        { status: 404 }
      );
    }

    console.error("Delete reservation error:", error);
    return NextResponse.json(
      { error: "予約の削除に失敗しました" },
      { status: 500 }
    );
  }
}

// PATCH /api/admin/reservations/[id] - 予約更新
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth();

    if (!session?.user || session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }

    const { id } = await params;
    const body = await request.json();
    const validationResult = updateReservationSchema.safeParse(body);

    if (!validationResult.success) {
      return NextResponse.json(
        { error: validationResult.error.issues[0].message },
        { status: 400 }
      );
    }

    const { menuIds, date, startTime, endTime, note, status, couponCode } = validationResult.data;

    // 予約が存在するか確認（変更通知メール用に全データ取得）
    const existingReservation = await prisma.reservation.findUnique({
      where: { id },
      include: {
        items: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
      },
    });

    if (!existingReservation) {
      return NextResponse.json(
        { error: "予約が見つかりません" },
        { status: 404 }
      );
    }

    // 更新データを構築
    const updateData: {
      date?: Date;
      startTime?: string;
      endTime?: string;
      totalPrice?: number;
      totalDuration?: number;
      menuSummary?: string;
      note?: string | null;
      status?: "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
      couponId?: string | null;
      couponCode?: string | null;
      couponDiscount?: number;
    } = {};

    // メニューが変更された場合
    let newMenus: DbMenu[] | null = null;
    let totalDuration = existingReservation.totalDuration;

    if (menuIds) {
      const menus = await prisma.menu.findMany({
        where: {
          id: { in: menuIds },
          isActive: true,
        },
        include: {
          category: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      }) as DbMenu[];

      if (menus.length !== menuIds.length) {
        return NextResponse.json(
          { error: "無効なメニューが含まれています" },
          { status: 400 }
        );
      }

      // 合計計算（DBメニューから直接）
      updateData.totalPrice = menus.reduce((sum, menu) => sum + menu.price, 0);
      updateData.totalDuration = menus.reduce((sum, menu) => sum + menu.duration, 0);
      updateData.menuSummary = menus.map((m) => m.name).join("、");
      totalDuration = updateData.totalDuration;
      newMenus = menus;
    }

    // 日時の更新（タイムゾーン対応）
    const newStartTime = startTime || existingReservation.startTime;

    if (date) {
      updateData.date = parseLocalDate(date);
    }

    if (startTime) {
      updateData.startTime = startTime;
    }

    // 終了時間の更新
    // 手動で終了時間が指定された場合は優先、それ以外はメニューから自動計算
    if (endTime) {
      // 手動で終了時間を指定（施術時間の調整用）
      updateData.endTime = endTime;
      // totalDurationを再計算
      const startMinutes = timeToMinutes(newStartTime);
      const endMinutes = timeToMinutes(endTime);
      updateData.totalDuration = endMinutes - startMinutes;
      totalDuration = updateData.totalDuration;
    } else if (startTime || menuIds) {
      // 自動計算（開始時間またはメニューが変更された場合）
      const startMinutes = timeToMinutes(newStartTime);
      const endMinutes = startMinutes + totalDuration;
      updateData.endTime = minutesToTime(endMinutes);
    }

    // 備考の更新
    if (note !== undefined) {
      updateData.note = note;
    }

    // ステータスの更新
    if (status) {
      updateData.status = status;
    }

    // 日時が変更された場合、重複チェック
    if (date || startTime || endTime || menuIds) {
      const checkDate = updateData.date || existingReservation.date;
      const checkStartTime = updateData.startTime || existingReservation.startTime;
      const checkEndTime = updateData.endTime || existingReservation.endTime;

      const conflictingReservation = await prisma.reservation.findFirst({
        where: {
          id: { not: id },
          date: checkDate,
          status: "CONFIRMED",
          OR: [
            {
              AND: [
                { startTime: { gte: checkStartTime } },
                { startTime: { lt: checkEndTime } },
              ],
            },
            {
              AND: [
                { endTime: { gt: checkStartTime } },
                { endTime: { lte: checkEndTime } },
              ],
            },
            {
              AND: [
                { startTime: { lte: checkStartTime } },
                { endTime: { gte: checkEndTime } },
              ],
            },
          ],
        },
      });

      if (conflictingReservation) {
        return NextResponse.json(
          { error: `この時間帯は既に予約があります（${conflictingReservation.startTime}〜${conflictingReservation.endTime}）` },
          { status: 409 }
        );
      }
    }

    // クーポン（任意）: 入力がある場合やメニュー変更時は割引額を再計算
    const effectiveTotalPrice = updateData.totalPrice ?? existingReservation.totalPrice;
    const nextCouponCode = couponCode !== undefined ? couponCode : existingReservation.couponCode ?? undefined;
    const effectiveDate = updateData.date || existingReservation.date;
    const effectiveStartTime = updateData.startTime || existingReservation.startTime;
    const effectiveWeekday = getJstWeekday(effectiveDate);
    const effectiveMenuIds = menuIds ?? existingReservation.items.map((i) => i.menuId);
    const effectiveCategories =
      newMenus?.map((m) => m.category.name) ?? existingReservation.items.map((i) => i.category);

    if (nextCouponCode !== undefined) {
      if (!nextCouponCode || nextCouponCode.trim() === "") {
        updateData.couponId = null;
        updateData.couponCode = null;
        updateData.couponDiscount = 0;
      } else {
        try {
          const { coupon, discount } = await validateCouponForReservation({
            code: nextCouponCode,
            subtotal: effectiveTotalPrice,
            customerId: existingReservation.userId,
            menuIds: effectiveMenuIds,
            categories: effectiveCategories,
            weekday: effectiveWeekday,
            time: effectiveStartTime,
          });
          updateData.couponId = coupon.id;
          updateData.couponCode = coupon.code;
          updateData.couponDiscount = discount;
        } catch (err) {
          const message = err instanceof Error ? err.message : "クーポンの検証に失敗しました";
          return NextResponse.json({ error: message }, { status: 400 });
        }
      }
    }

    // トランザクションで予約を更新
    const updatedReservation = await prisma.$transaction(async (tx) => {
      // メニューが変更された場合、既存のアイテムを削除して新規作成
      if (newMenus) {
        await tx.reservationItem.deleteMany({
          where: { reservationId: id },
        });

        await tx.reservationItem.createMany({
          data: newMenus.map((menu, index) => ({
            reservationId: id,
            menuId: menu.id,
            menuName: menu.name,
            category: menu.category.name,
            price: menu.price,
            duration: menu.duration,
            orderIndex: index,
          })),
        });
      }

      // 予約本体を更新
      return tx.reservation.update({
        where: { id },
        data: updateData,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
            },
          },
          coupon: {
            select: {
              id: true,
              code: true,
              name: true,
              type: true,
              value: true,
            },
          },
          items: {
            orderBy: { orderIndex: "asc" },
          },
        },
      });
    });

    // SB連携：確定・取り消し・日時の変更をSOGAに伝える（受け口 ADMIN）
    if (
      updatedReservation.status !== existingReservation.status ||
      updatedReservation.date.getTime() !== new Date(existingReservation.date).getTime() ||
      updatedReservation.startTime !== existingReservation.startTime ||
      updatedReservation.endTime !== existingReservation.endTime
    ) {
      await syncReservationToSb(id, "ADMIN");
    }

    // メール送信処理（送り終わるまで待つ。Vercelでは応答後の処理が止まることがあるため。エラー時もAPIは成功扱い）
    const customerEmail = updatedReservation.user?.email;
    const emails: Promise<unknown>[] = [];

    // ステータスがCANCELLEDに変更された場合 → キャンセル通知メール
    if (status === "CANCELLED" && existingReservation.status !== "CANCELLED") {
      // 顧客へのキャンセル通知
      if (customerEmail) {
        emails.push(sendReservationCancellationEmail(customerEmail, {
          reservationId: updatedReservation.id,
          customerName: updatedReservation.user?.name || 'お客様',
          date: new Date(updatedReservation.date),
          startTime: updatedReservation.startTime,
          menuSummary: updatedReservation.menuSummary,
        }).catch((err) => {
          console.error('Failed to send cancellation email to customer:', err);
        }));
      }

      // 管理者へのキャンセル通知
      emails.push(sendAdminCancellationEmail({
        reservationId: updatedReservation.id,
        customerName: updatedReservation.user?.name || 'お客様',
        customerEmail: customerEmail,
        customerPhone: updatedReservation.user?.phone,
        date: new Date(updatedReservation.date),
        startTime: updatedReservation.startTime,
        menuSummary: updatedReservation.menuSummary,
        totalPrice: updatedReservation.totalPrice,
        cancelledByAdmin: true,
      }).catch((err) => {
        console.error('Failed to send cancellation notification to admin:', err);
      }));
    }
    // それ以外で日時・メニュー・料金が変更された場合 → 変更通知メール
    else if (customerEmail && status !== "CANCELLED") {
      const dateChanged = date && parseLocalDate(date).getTime() !== new Date(existingReservation.date).getTime();
      const timeChanged = (startTime && startTime !== existingReservation.startTime) ||
                          (endTime && endTime !== existingReservation.endTime);
      // メニューを送ってきても、同じメニュー・同じ順なら変更ではない（保存し直しただけ）
      const oldMenuIds = [...existingReservation.items]
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((item) => item.menuId);
      const menuChanged = menuIds !== undefined &&
        (menuIds.length !== oldMenuIds.length || menuIds.some((menuId, index) => menuId !== oldMenuIds[index]));
      const priceChanged = updatedReservation.totalPrice !== existingReservation.totalPrice;

      // 重要な変更がある場合のみ通知
      if (dateChanged || timeChanged || menuChanged || priceChanged) {
        emails.push(sendReservationChangeEmail(customerEmail, {
          reservationId: updatedReservation.id,
          customerName: updatedReservation.user?.name || 'お客様',
          oldDate: new Date(existingReservation.date),
          oldStartTime: existingReservation.startTime,
          oldEndTime: existingReservation.endTime,
          oldMenuSummary: existingReservation.menuSummary,
          oldTotalPrice: existingReservation.totalPrice,
          newDate: new Date(updatedReservation.date),
          newStartTime: updatedReservation.startTime,
          newEndTime: updatedReservation.endTime,
          newMenuSummary: updatedReservation.menuSummary,
          newTotalPrice: updatedReservation.totalPrice,
          note: updatedReservation.note,
        }).catch((err) => {
          console.error('Failed to send change notification email:', err);
        }));
      }
    }
    await Promise.all(emails);

    return NextResponse.json(updatedReservation);
  } catch (error) {
    console.error("Update reservation error:", error);
    return NextResponse.json(
      { error: "予約の更新に失敗しました" },
      { status: 500 }
    );
  }
}
