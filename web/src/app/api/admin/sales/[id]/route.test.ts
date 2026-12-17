// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const saleFindUnique = vi.fn();
const saleUpdateMany = vi.fn();
const saleDeleteMany = vi.fn();
const paymentMethodFindMany = vi.fn();
const paymentDeleteMany = vi.fn();
const paymentCreateMany = vi.fn();
const auditCreateMany = vi.fn();
const checkAdminAuth = vi.fn();

const tx = {
  sale: { updateMany: (...a: unknown[]) => saleUpdateMany(...a) },
  payment: {
    deleteMany: (...a: unknown[]) => paymentDeleteMany(...a),
    createMany: (...a: unknown[]) => paymentCreateMany(...a),
  },
  saleAuditLog: { createMany: (...a: unknown[]) => auditCreateMany(...a) },
};

vi.mock("@/lib/db", () => ({
  prisma: {
    sale: {
      findUnique: (...a: unknown[]) => saleFindUnique(...a),
      deleteMany: (...a: unknown[]) => saleDeleteMany(...a),
    },
    paymentMethodSetting: { findMany: (...a: unknown[]) => paymentMethodFindMany(...a) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  },
}));
vi.mock("@/lib/auth", () => ({ checkAdminAuth: () => checkAdminAuth() }));

const { PATCH, DELETE } = await import("./route");

const ctx = { params: Promise.resolve({ id: "sale_1" }) };

function patch(body: unknown) {
  return PATCH(
    new Request("https://mone.example.com/api/admin/sales/sale_1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    ctx
  );
}

const updatedAt = new Date("2026-12-17T03:00:00Z");
// クレジットで6,100円払った会計（6,600円のメニュー、クーポン500円引き）
const paidSale = {
  id: "sale_1",
  paymentStatus: "PAID",
  totalAmount: 6100,
  note: null,
  updatedAt,
  payments: [{ paymentMethod: "CREDIT", amount: 6100 }],
};

const ACTIVE = ["CASH", "CREDIT", "QR", "KOHTSUKEI", "ID", "QUICPAY"];

beforeEach(() => {
  for (const fn of [saleFindUnique, saleUpdateMany, saleDeleteMany, paymentMethodFindMany, paymentDeleteMany, paymentCreateMany, auditCreateMany, checkAdminAuth]) fn.mockReset();
  checkAdminAuth.mockResolvedValue({ error: null, user: { id: "admin_1", role: "ADMIN" } });
  saleFindUnique.mockResolvedValue(paidSale);
  saleUpdateMany.mockResolvedValue({ count: 1 });
  paymentMethodFindMany.mockImplementation(({ where }: { where: { code: { in: string[] } } }) =>
    Promise.resolve(ACTIVE.filter((code) => where.code.in.includes(code)).map((code) => ({ code })))
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("PATCH /api/admin/sales/[id]", () => {
  it("changes how a credit-card sale was paid without changing the total, and records it", async () => {
    const res = await patch({
      payments: [
        { paymentMethod: "CASH", amount: 1000 },
        { paymentMethod: "CREDIT", amount: 5100 },
      ],
    });
    expect(res.status).toBe(200);
    expect(saleUpdateMany).toHaveBeenCalledWith({
      where: { id: "sale_1", paymentStatus: "PAID", updatedAt },
      data: { paymentMethod: "CASH" },
    });
    expect(paymentCreateMany).toHaveBeenCalledWith({
      data: [
        { saleId: "sale_1", paymentMethod: "CASH", amount: 1000, orderIndex: 0 },
        { saleId: "sale_1", paymentMethod: "CREDIT", amount: 5100, orderIndex: 1 },
      ],
    });
    expect(auditCreateMany).toHaveBeenCalledWith({
      data: [
        {
          saleId: "sale_1",
          action: "UPDATE",
          changedField: "payments",
          oldValue: "CREDIT:6100",
          newValue: "CASH:1000, CREDIT:5100",
          actedBy: "admin_1",
        },
      ],
    });
  });

  it("refuses to change items or amounts and points to cancel and re-checkout", async () => {
    const res = await patch({ items: [], discountAmount: 600 });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("取り消してから、再会計");
    expect(saleUpdateMany).not.toHaveBeenCalled();
  });

  it("refuses payments that do not add up to the sale total", async () => {
    const res = await patch({ payments: [{ paymentMethod: "CREDIT", amount: 6600 }] });
    expect(res.status).toBe(400);
    expect(saleUpdateMany).not.toHaveBeenCalled();
  });

  it("refuses a payment method that is not set up (such as the old CREDIT_CARD code)", async () => {
    const res = await patch({ payments: [{ paymentMethod: "CREDIT_CARD", amount: 6100 }] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("CREDIT_CARD");
  });

  it("keeps a method this sale already used even after it was switched off", async () => {
    saleFindUnique.mockResolvedValue({ ...paidSale, payments: [{ paymentMethod: "OLD", amount: 6100 }] });
    const res = await patch({ payments: [{ paymentMethod: "OLD", amount: 6100 }], note: "メモ" });
    expect(res.status).toBe(200);
    expect(auditCreateMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ changedField: "note", oldValue: "", newValue: "メモ" })],
    });
  });

  it("writes nothing when nothing changed", async () => {
    const res = await patch({ payments: [{ paymentMethod: "CREDIT", amount: 6100 }], note: "" });
    expect(res.status).toBe(200);
    expect(saleUpdateMany).not.toHaveBeenCalled();
    expect(auditCreateMany).not.toHaveBeenCalled();
  });

  it("does not change a cancelled sale", async () => {
    saleFindUnique.mockResolvedValue({ ...paidSale, paymentStatus: "CANCELLED" });
    const res = await patch({ note: "メモ" });
    expect(res.status).toBe(409);
  });

  it("does not overwrite a sale changed or cancelled in the meantime", async () => {
    saleUpdateMany.mockResolvedValue({ count: 0 });
    const res = await patch({ note: "メモ" });
    expect(res.status).toBe(409);
    expect(auditCreateMany).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/admin/sales/[id]", () => {
  it("does not delete a paid sale", async () => {
    saleFindUnique.mockResolvedValue({ id: "sale_1", paymentStatus: "PAID", _count: { auditLogs: 0 } });
    const res = await DELETE(new Request("https://mone.example.com") as never, ctx);
    expect(res.status).toBe(409);
    expect(saleDeleteMany).not.toHaveBeenCalled();
  });

  it("does not delete a cancelled sale", async () => {
    saleFindUnique.mockResolvedValue({ id: "sale_1", paymentStatus: "CANCELLED", _count: { auditLogs: 1 } });
    const res = await DELETE(new Request("https://mone.example.com") as never, ctx);
    expect(res.status).toBe(409);
  });

  it("deletes an unpaid sale with no history", async () => {
    saleFindUnique.mockResolvedValue({ id: "sale_1", paymentStatus: "PENDING", _count: { auditLogs: 0 } });
    saleDeleteMany.mockResolvedValue({ count: 1 });
    const res = await DELETE(new Request("https://mone.example.com") as never, ctx);
    expect(res.status).toBe(200);
    expect(saleDeleteMany).toHaveBeenCalledWith({ where: { id: "sale_1", paymentStatus: "PENDING" } });
  });
});
