// src/app/api/admin/sales/[id]/recheckout/route.ts
// 再会計（SOGAの再会計にならう）：取消した会計の内容を、新規会計の画面に入れ直すために返す。
// これ自体は何も書き換えない。新しい会計は、いつもの新規会計（POST /api/admin/sales）で登録する。

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkAdminAuth } from "@/lib/auth";
import { dbDateToJstDateString } from "@/lib/date-utils";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { error } = await checkAdminAuth();
    if (error) return error;

    const { id } = await params;
    const sale = await prisma.sale.findUnique({
      where: { id },
      include: {
        coupon: { select: { id: true, code: true, name: true } },
        items: { orderBy: { orderIndex: "asc" } },
        payments: { orderBy: { orderIndex: "asc" } },
      },
    });
    if (!sale) {
      return NextResponse.json({ error: "会計が見つかりません" }, { status: 404 });
    }
    if (sale.paymentStatus !== "CANCELLED") {
      return NextResponse.json({ error: "取消済みの会計から再会計できます" }, { status: 409 });
    }

    // 元の予約は、まだ「確定」で、他の会計に使われていなければ付け直す
    let reservation = null;
    let reservationNotice: string | null = null;
    if (sale.cancelledReservationId) {
      const found = await prisma.reservation.findUnique({
        where: { id: sale.cancelledReservationId },
        select: {
          id: true,
          date: true,
          startTime: true,
          endTime: true,
          status: true,
          totalPrice: true,
          menuSummary: true,
          couponId: true,
          couponCode: true,
          couponDiscount: true,
          user: { select: { id: true, name: true, phone: true, email: true } },
          items: {
            select: { id: true, menuId: true, menuName: true, category: true, price: true, duration: true },
            orderBy: { orderIndex: "asc" },
          },
          sale: { select: { saleNumber: true } },
        },
      });
      if (!found) {
        reservationNotice = "元の予約が見つからないため、予約なしで会計します";
      } else if (found.sale) {
        // SOGAと同じく、予約に別の会計があれば再会計しない（同じ会計を二重に登録しないため）
        return NextResponse.json(
          { error: `この予約には既に別の会計（${found.sale.saleNumber}）が登録されています` },
          { status: 409 }
        );
      } else if (found.status !== "CONFIRMED") {
        reservationNotice = "元の予約が確定の状態ではないため、予約なしで会計します";
      } else {
        const { sale: _ignored, ...rest } = found;
        void _ignored;
        reservation = rest;
      }
    }

    return NextResponse.json({
      sale: {
        id: sale.id,
        saleNumber: sale.saleNumber,
        userId: sale.userId,
        customerName: sale.customerName,
        customerPhone: sale.customerPhone,
        saleDate: dbDateToJstDateString(sale.saleDate),
        saleTime: sale.saleTime,
        note: sale.note,
        discountAmount: sale.discountAmount,
        couponDiscount: sale.couponDiscount,
        coupon: sale.coupon,
        items: sale.items.map((item) => ({
          itemType: item.itemType,
          menuId: item.menuId,
          menuName: item.menuName,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
        })),
        payments: sale.payments.map((p) => ({ paymentMethod: p.paymentMethod, amount: p.amount })),
      },
      reservation,
      reservationNotice,
    });
  } catch (error) {
    console.error("Recheckout prefill error:", error);
    return NextResponse.json({ error: "再会計の準備に失敗しました" }, { status: 500 });
  }
}
