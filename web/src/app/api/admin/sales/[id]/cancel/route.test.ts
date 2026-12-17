// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const saleFindUnique = vi.fn();
const saleUpdateMany = vi.fn();
const saleFindUniqueOrThrow = vi.fn();
const auditCreate = vi.fn();
const reservationUpdateMany = vi.fn();
const couponUsageDeleteMany = vi.fn();
const couponUpdateMany = vi.fn();
const checkAdminAuth = vi.fn();

const tx = {
  sale: {
    updateMany: (...a: unknown[]) => saleUpdateMany(...a),
    findUniqueOrThrow: (...a: unknown[]) => saleFindUniqueOrThrow(...a),
  },
  saleAuditLog: { create: (...a: unknown[]) => auditCreate(...a) },
  reservation: { updateMany: (...a: unknown[]) => reservationUpdateMany(...a) },
  couponUsage: { deleteMany: (...a: unknown[]) => couponUsageDeleteMany(...a) },
  coupon: { updateMany: (...a: unknown[]) => couponUpdateMany(...a) },
};

vi.mock("@/lib/db", () => ({
  prisma: {
    sale: { findUnique: (...a: unknown[]) => saleFindUnique(...a) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  },
}));
vi.mock("@/lib/auth", () => ({ checkAdminAuth: () => checkAdminAuth() }));

const { POST } = await import("./route");

function cancel(body: unknown) {
  return POST(
    new Request("https://mone.example.com/api/admin/sales/sale_1/cancel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ id: "sale_1" }) }
  );
}

beforeEach(() => {
  for (const fn of [saleFindUnique, saleUpdateMany, saleFindUniqueOrThrow, auditCreate, reservationUpdateMany, couponUsageDeleteMany, couponUpdateMany, checkAdminAuth]) fn.mockReset();
  checkAdminAuth.mockResolvedValue({ error: null, user: { id: "admin_1", role: "ADMIN" } });
  saleFindUnique.mockResolvedValue({ id: "sale_1", paymentStatus: "PAID", reservationId: "res_1", couponId: "cp_1" });
  saleUpdateMany.mockResolvedValue({ count: 1 });
  couponUsageDeleteMany.mockResolvedValue({ count: 1 });
  saleFindUniqueOrThrow.mockResolvedValue({ id: "sale_1", paymentStatus: "CANCELLED" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/admin/sales/[id]/cancel", () => {
  it("keeps the sale as cancelled with the reason, and frees its reservation for a new checkout", async () => {
    const res = await cancel({ reason: " 金額の入力間違い " });
    expect(res.status).toBe(200);

    const update = saleUpdateMany.mock.calls[0][0];
    expect(update.where).toEqual({ id: "sale_1", paymentStatus: "PAID", cancelledAt: null });
    expect(update.data).toMatchObject({
      paymentStatus: "CANCELLED",
      cancelReason: "金額の入力間違い",
      reservationId: null,
      cancelledReservationId: "res_1",
    });
    expect(update.data.cancelledAt).toBeInstanceOf(Date);

    expect(auditCreate).toHaveBeenCalledWith({
      data: { saleId: "sale_1", action: "CANCEL", reason: "金額の入力間違い", actedBy: "admin_1" },
    });
    // 会計で来店済みにした予約だけ確定に戻す
    expect(reservationUpdateMany).toHaveBeenCalledWith({
      where: { id: "res_1", status: "COMPLETED" },
      data: { status: "CONFIRMED" },
    });
  });

  it("gives the coupon use back", async () => {
    await cancel({ reason: "やり直し" });
    expect(couponUsageDeleteMany).toHaveBeenCalledWith({ where: { saleId: "sale_1" } });
    expect(couponUpdateMany).toHaveBeenCalledWith({
      where: { id: "cp_1", usageCount: { gt: 0 } },
      data: { usageCount: { decrement: 1 } },
    });
  });

  it("does not touch reservations or coupons for a walk-in sale without a coupon", async () => {
    saleFindUnique.mockResolvedValue({ id: "sale_1", paymentStatus: "PAID", reservationId: null, couponId: null });
    couponUsageDeleteMany.mockResolvedValue({ count: 0 });
    const res = await cancel({ reason: "やり直し" });
    expect(res.status).toBe(200);
    expect(saleUpdateMany.mock.calls[0][0].data).not.toHaveProperty("reservationId");
    expect(reservationUpdateMany).not.toHaveBeenCalled();
    expect(couponUpdateMany).not.toHaveBeenCalled();
  });

  it("needs a reason", async () => {
    const res = await cancel({ reason: "   " });
    expect(res.status).toBe(400);
    expect(saleUpdateMany).not.toHaveBeenCalled();
  });

  it("refuses a sale that is already cancelled", async () => {
    saleFindUnique.mockResolvedValue({ id: "sale_1", paymentStatus: "CANCELLED", reservationId: null, couponId: null });
    const res = await cancel({ reason: "やり直し" });
    expect(res.status).toBe(409);
  });

  it("does not give things back twice when the sale was cancelled at the same time", async () => {
    saleUpdateMany.mockResolvedValue({ count: 0 });
    const res = await cancel({ reason: "やり直し" });
    expect(res.status).toBe(409);
    expect(reservationUpdateMany).not.toHaveBeenCalled();
    expect(couponUsageDeleteMany).not.toHaveBeenCalled();
  });
});
