// src/lib/sb-hub-review.ts
// SBの反映をオーナーが確かめる予約の決まりと、申込（SBで確かめてから確定する予約）が確定した時の確定メール。
// 確定メールは、SOGAから「SBに反映した」と届いた時（Webhook）と、オーナーがSBで確かめた時（管理画面）の両方で使う。

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sendReservationConfirmationEmail } from "@/lib/email";
import { getJstTodayDbDate } from "@/lib/date-utils";
import { getSbBookingState } from "@/lib/sb-hub";

/** SOGAに送ってからこれだけ経っても「反映待ち」のままなら、止まっているとみなして確認一覧に出す。 */
const PENDING_STUCK_MS = 30 * 60_000;

/** オーナーが確かめる予約。過ぎた日の「反映待ち・不明」は出さない（要確認の印と申込は日付に関係なく出す）。 */
export function sbReviewWhere(now = new Date()): Prisma.ReservationWhereInput & { OR: Prisma.ReservationWhereInput[] } {
  const today = getJstTodayDbDate(now);
  return {
    OR: [
      { sbNeedsReview: true },
      { sbRequested: true, status: "CONFIRMED" },
      {
        date: { gte: today },
        status: { in: ["CONFIRMED", "CANCELLED"] },
        sbState: { in: ["VERIFY_REQUIRED", "MANUAL_REQUIRED"] },
      },
      {
        date: { gte: today },
        status: { in: ["CONFIRMED", "CANCELLED"] },
        sbState: "PENDING",
        createdAt: { lt: new Date(now.getTime() - PENDING_STUCK_MS) },
      },
    ],
  };
}

/** 一度に聞き直す予約の上限（管理画面を開くたびに SOGA を何度も呼ばない）。 */
const RECHECK_LIMIT = 10;

/**
 * MONËでは「SB反映済み」なのに、SOGAではまだ決着していないかもしれない予約を、SOGAに聞き直す。
 * SOGAは同じ状態を二度は知らせない。2026-11-21 に出ていた版は「SBに入っていた」をSOGAに伝えずにMONËの中だけで反映済みにしたので、
 * その予約はSOGAで「確認が必要」のまま残り、MONËの確認一覧からは消えていた（SOGAは30分ごとにSBを確かめ続ける）。
 * SOGAの番号がない反映済みの予約だけを聞く（SOGAが反映を確かめた予約は、ふつう番号が届いている）。
 * SOGAが「確認が必要」と答えたら、この版のまま一覧に戻し、オーナーがもう一度SBで確かめてSOGAに伝えられるようにする。
 */
export async function recheckUnsettledSbBookings(
  { now = new Date(), getState = getSbBookingState }: { now?: Date; getState?: typeof getSbBookingState } = {}
): Promise<void> {
  const rows = await prisma.reservation.findMany({
    where: {
      date: { gte: getJstTodayDbDate(now) },
      status: "CONFIRMED",
      sbState: "APPLIED",
      sbVersion: { gt: 0 },
      sbReservationNo: null,
    },
    orderBy: [{ date: "asc" }, { startTime: "asc" }],
    take: RECHECK_LIMIT,
    select: { id: true, sbVersion: true },
  });
  await Promise.all(rows.map(async (row) => {
    const answer = await getState(row.id);
    // 届かない・SOGAが知らない・別の版の答えは、何も変えない。
    if (answer.kind !== "FOUND" || answer.version !== row.sbVersion) return;
    const unchanged = { id: row.id, status: "CONFIRMED" as const, sbState: "APPLIED" as const, sbVersion: row.sbVersion };
    if (answer.state === "VERIFY_REQUIRED" || answer.state === "MANUAL_REQUIRED") {
      await prisma.reservation.updateMany({ where: unchanged, data: { sbState: answer.state, sbNeedsReview: true } });
    } else if (answer.state === "APPLIED" && answer.sbReservationNo) {
      // SOGAも反映済み。番号を残せば、次からは聞かない。
      await prisma.reservation.updateMany({ where: { ...unchanged, sbReservationNo: null }, data: { sbReservationNo: answer.sbReservationNo } });
    }
  }));
}

/** 送れた時 true。メールアドレスのないお客様・送信の失敗は false。 */
export async function sendRequestConfirmedEmail(reservationId: string): Promise<boolean> {
  const reservation = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: { user: { select: { name: true, email: true } } },
  });
  const email = reservation?.user?.email;
  if (!reservation || !email) return false;
  const result = await sendReservationConfirmationEmail(email, {
    reservationId: reservation.id,
    customerName: reservation.user?.name || "お客様",
    date: new Date(reservation.date),
    startTime: reservation.startTime,
    endTime: reservation.endTime,
    menuSummary: reservation.menuSummary,
    totalPrice: reservation.totalPrice,
    couponDiscount: reservation.couponDiscount,
    note: reservation.note || undefined,
  });
  return result.success;
}
