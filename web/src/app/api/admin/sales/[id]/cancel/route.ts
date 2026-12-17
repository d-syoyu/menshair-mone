// src/app/api/admin/sales/[id]/cancel/route.ts
// 会計の取消（SOGAの取消にならう）。会計は消さずに「取消済み」として残し、理由を履歴に残す。
// 予約から作った会計なら、予約を「確定」に戻して会計から外す（同じ予約から再会計できる）。
// クーポンを使っていれば、利用回数を戻す。

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { checkAdminAuth } from "@/lib/auth";

const cancelSchema = z.object({
  reason: z.string().trim().min(1, "取消理由は必須です").max(500, "取消理由が長すぎます"),
});

class CancelConflictError extends Error {}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { error, user } = await checkAdminAuth();
    if (error) return error;

    const { id } = await params;
    const parsed = cancelSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }
    const reason = parsed.data.reason;

    const existing = await prisma.sale.findUnique({
      where: { id },
      select: { id: true, paymentStatus: true, reservationId: true, couponId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "会計が見つかりません" }, { status: 404 });
    }
    if (existing.paymentStatus === "CANCELLED") {
      return NextResponse.json({ error: "この会計は既に取消済みです" }, { status: 409 });
    }
    if (existing.paymentStatus !== "PAID") {
      return NextResponse.json({ error: "支払済みの会計だけ取り消せます" }, { status: 409 });
    }

    const sale = await prisma.$transaction(async (tx) => {
      // 読んだ後に他で取り消されていたら、二重に戻さない
      const claimed = await tx.sale.updateMany({
        where: { id, paymentStatus: "PAID", cancelledAt: null },
        data: {
          paymentStatus: "CANCELLED",
          cancelledAt: new Date(),
          cancelReason: reason,
          // 予約は一つの会計にしか付けられないので、外して控えに移す
          ...(existing.reservationId
            ? { reservationId: null, cancelledReservationId: existing.reservationId }
            : {}),
        },
      });
      if (claimed.count !== 1) throw new CancelConflictError();

      await tx.saleAuditLog.create({
        data: { saleId: id, action: "CANCEL", reason, actedBy: user?.id ?? null },
      });

      // 会計で「来店済み」にした予約を「確定」に戻す（新規会計の予約一覧にまた出る）。
      // 会計の後に別の状態（キャンセル等）にした予約は、そのままにする。
      if (existing.reservationId) {
        await tx.reservation.updateMany({
          where: { id: existing.reservationId, status: "COMPLETED" },
          data: { status: "CONFIRMED" },
        });
      }

      // クーポンの利用を戻す
      const usage = await tx.couponUsage.deleteMany({ where: { saleId: id } });
      if (usage.count > 0 && existing.couponId) {
        await tx.coupon.updateMany({
          where: { id: existing.couponId, usageCount: { gt: 0 } },
          data: { usageCount: { decrement: 1 } },
        });
      }

      return tx.sale.findUniqueOrThrow({
        where: { id },
        include: {
          items: { orderBy: { orderIndex: "asc" } },
          payments: { orderBy: { orderIndex: "asc" } },
          auditLogs: { orderBy: { createdAt: "asc" } },
        },
      });
    });

    return NextResponse.json(sale);
  } catch (error) {
    if (error instanceof CancelConflictError) {
      return NextResponse.json({ error: "会計の状態が変わったため取り消せませんでした" }, { status: 409 });
    }
    console.error("Cancel sale error:", error);
    return NextResponse.json({ error: "会計の取消に失敗しました" }, { status: 500 });
  }
}
