// src/app/api/admin/sales/[id]/route.ts
// MONË Salon - Sale Individual API

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkAdminAuth } from "@/lib/auth";
import { z } from "zod";
import { describePayments, findUnknownPaymentMethod } from "@/lib/sale-payments";

// 会計の変更で受け付ける内容（SOGAと同じく、金額・明細は変えない）。
// 支払方法の内訳と備考だけ直せる。金額や明細を直すときは、取消してから再会計する。
const paymentSchema = z.object({
  paymentMethod: z.string().min(1, "支払方法は必須です"),
  amount: z.number().int().positive("支払金額は1円以上にしてください"),
});

const updateSaleSchema = z.object({
  payments: z.array(paymentSchema).min(1, "支払情報は1件以上必要です").optional(),
  note: z.string().max(2000, "備考が長すぎます").nullable().optional(),
});

// 金額・明細・状態に関わる項目。送られてきたら、取消→再会計を案内する。
const FIXED_FIELDS = ["items", "discountAmount", "couponId", "couponDiscount", "subtotal", "totalAmount", "taxAmount", "paymentStatus", "saleDate", "saleTime", "reservationId", "userId"];

// GET /api/admin/sales/[id] - 会計詳細取得
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 管理者権限チェック
    const { error } = await checkAdminAuth();
    if (error) return error;

    const { id } = await params;

    const sale = await prisma.sale.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        },
        reservation: {
          select: {
            id: true,
            date: true,
            startTime: true,
            status: true,
          },
        },
        items: {
          orderBy: { orderIndex: "asc" },
        },
        payments: {
          orderBy: { orderIndex: "asc" },
        },
        createdByUser: {
          select: {
            id: true,
            name: true,
          },
        },
        coupon: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        auditLogs: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!sale) {
      return NextResponse.json(
        { error: "会計が見つかりません" },
        { status: 404 }
      );
    }

    return NextResponse.json(sale);
  } catch (error) {
    console.error("Get sale error:", error);
    return NextResponse.json(
      { error: "会計の取得に失敗しました" },
      { status: 500 }
    );
  }
}

// PATCH /api/admin/sales/[id] - 支払方法・備考の変更（変更は履歴に残す）
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { error, user } = await checkAdminAuth();
    if (error) return error;

    const { id } = await params;
    const body = await request.json();

    if (body && typeof body === "object" && FIXED_FIELDS.some((field) => field in body)) {
      return NextResponse.json(
        { error: "金額や明細は変更できません。会計を取り消してから、再会計してください" },
        { status: 400 }
      );
    }

    const validationResult = updateSaleSchema.safeParse(body);
    if (!validationResult.success) {
      return NextResponse.json(
        { error: validationResult.error.issues[0].message },
        { status: 400 }
      );
    }
    const data = validationResult.data;

    const existingSale = await prisma.sale.findUnique({
      where: { id },
      include: { payments: { orderBy: { orderIndex: "asc" } } },
    });
    if (!existingSale) {
      return NextResponse.json({ error: "会計が見つかりません" }, { status: 404 });
    }
    if (existingSale.paymentStatus === "CANCELLED") {
      return NextResponse.json({ error: "取消済みの会計は変更できません" }, { status: 409 });
    }

    const auditEntries: Array<{ changedField: string; oldValue: string; newValue: string }> = [];

    // 支払方法：合計はそのまま、内訳（方法と金額の割り振り）だけ変えられる
    let newPayments: Array<{ paymentMethod: string; amount: number }> | null = null;
    if (data.payments) {
      const paymentTotal = data.payments.reduce((sum, p) => sum + p.amount, 0);
      if (paymentTotal !== existingSale.totalAmount) {
        return NextResponse.json(
          { error: `支払総額が合計金額と一致しません（支払: ¥${paymentTotal}, 合計: ¥${existingSale.totalAmount}）` },
          { status: 400 }
        );
      }
      const unknown = await findUnknownPaymentMethod(prisma, data.payments, {
        alreadyUsed: existingSale.payments.map((p) => p.paymentMethod),
      });
      if (unknown) {
        return NextResponse.json(
          { error: `支払方法「${unknown}」は登録されていません` },
          { status: 400 }
        );
      }
      const oldValue = describePayments(existingSale.payments);
      const newValue = describePayments(data.payments);
      if (oldValue !== newValue) {
        newPayments = data.payments;
        auditEntries.push({ changedField: "payments", oldValue, newValue });
      }
    }

    // 備考
    let newNote: string | null | undefined;
    if (data.note !== undefined) {
      const note = data.note?.trim() || null;
      if (note !== (existingSale.note ?? null)) {
        newNote = note;
        auditEntries.push({ changedField: "note", oldValue: existingSale.note ?? "", newValue: note ?? "" });
      }
    }

    if (auditEntries.length > 0) {
      await prisma.$transaction(async (tx) => {
        // 読んだ後に取消・変更されていたら、上書きしない
        const claimed = await tx.sale.updateMany({
          where: { id, paymentStatus: existingSale.paymentStatus, updatedAt: existingSale.updatedAt },
          data: {
            ...(newPayments ? { paymentMethod: newPayments[0].paymentMethod } : {}),
            ...(newNote !== undefined ? { note: newNote } : {}),
          },
        });
        if (claimed.count !== 1) throw new SaleConflictError();

        if (newPayments) {
          await tx.payment.deleteMany({ where: { saleId: id } });
          await tx.payment.createMany({
            data: newPayments.map((payment, i) => ({
              saleId: id,
              paymentMethod: payment.paymentMethod,
              amount: payment.amount,
              orderIndex: i,
            })),
          });
        }

        await tx.saleAuditLog.createMany({
          data: auditEntries.map((entry) => ({
            saleId: id,
            action: "UPDATE",
            changedField: entry.changedField,
            oldValue: entry.oldValue,
            newValue: entry.newValue,
            actedBy: user?.id ?? null,
          })),
        });
      });
    }

    const sale = await prisma.sale.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, phone: true } },
        items: { orderBy: { orderIndex: "asc" } },
        payments: { orderBy: { orderIndex: "asc" } },
        auditLogs: { orderBy: { createdAt: "asc" } },
      },
    });

    return NextResponse.json(sale);
  } catch (error) {
    if (error instanceof SaleConflictError) {
      return NextResponse.json(
        { error: "会計が他の操作で変わったため、保存できませんでした。開き直してください" },
        { status: 409 }
      );
    }
    console.error("Update sale error:", error);
    return NextResponse.json(
      { error: "会計の更新に失敗しました" },
      { status: 500 }
    );
  }
}

// DELETE /api/admin/sales/[id] - 未払いの会計の削除
// 支払済み・取消済みの会計は消さない（売上の記録を残す）。直すときは取消を使う。
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { error } = await checkAdminAuth();
    if (error) return error;

    const { id } = await params;

    const sale = await prisma.sale.findUnique({
      where: { id },
      select: { id: true, paymentStatus: true, _count: { select: { auditLogs: true } } },
    });

    if (!sale) {
      return NextResponse.json(
        { error: "会計が見つかりません" },
        { status: 404 }
      );
    }

    if (sale.paymentStatus !== "PENDING") {
      return NextResponse.json(
        { error: "支払済み・取消済みの会計は削除できません。直すときは会計を取り消してください" },
        { status: 409 }
      );
    }
    if (sale._count.auditLogs > 0) {
      return NextResponse.json(
        { error: "変更履歴がある会計は削除できません" },
        { status: 409 }
      );
    }

    // 削除処理（SaleItem, Paymentはカスケード削除される）
    const deleted = await prisma.sale.deleteMany({
      where: { id, paymentStatus: "PENDING" },
    });
    if (deleted.count !== 1) {
      return NextResponse.json(
        { error: "会計の状態が変わったため削除できません" },
        { status: 409 }
      );
    }

    return NextResponse.json({ message: "会計を削除しました" });
  } catch (error) {
    console.error("Delete sale error:", error);
    return NextResponse.json(
      { error: "会計の削除に失敗しました" },
      { status: 500 }
    );
  }
}

class SaleConflictError extends Error {}
