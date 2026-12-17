// 会計の支払方法の照合と、変更履歴に残す形。
// 支払方法は管理画面（POS設定）で追加・変更できるので、コードは決め打ちにせずDBの設定と照合する。

import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export interface SalePaymentInput {
  paymentMethod: string;
  amount: number;
}

/**
 * 設定にない支払方法のコードを1つ返す（すべて使えるなら null）。
 * 新しい会計では有効な支払方法だけ使える。既にある会計を直すときは、
 * その会計で使っていた支払方法なら、あとで無効にしていても使える。
 */
export async function findUnknownPaymentMethod(
  db: Db,
  payments: SalePaymentInput[],
  options: { alreadyUsed?: string[] } = {}
): Promise<string | null> {
  const codes = [...new Set(payments.map((p) => p.paymentMethod))];
  const known = await db.paymentMethodSetting.findMany({
    where: { code: { in: codes }, isActive: true },
    select: { code: true },
  });
  const allowed = new Set([...known.map((m) => m.code), ...(options.alreadyUsed ?? [])]);
  return codes.find((code) => !allowed.has(code)) ?? null;
}

/** 変更履歴に残す支払の書き方（例："CREDIT:6100, CASH:500"） */
export function describePayments(payments: SalePaymentInput[]): string {
  return payments.map((p) => `${p.paymentMethod}:${p.amount}`).join(", ");
}
