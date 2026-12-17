// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const saleFindUnique = vi.fn();
const saleUpdate = vi.fn();
const paymentMethodFindMany = vi.fn();
const paymentCreate = vi.fn();
const checkAdminAuth = vi.fn();

const tx = {
  sale: { update: (...a: unknown[]) => saleUpdate(...a) },
  saleItem: { deleteMany: vi.fn(), create: vi.fn() },
  payment: { deleteMany: vi.fn(), create: (...a: unknown[]) => paymentCreate(...a) },
  menu: { findUnique: vi.fn().mockResolvedValue({ categoryId: "cat_1" }) },
};

vi.mock("@/lib/db", () => ({
  prisma: {
    sale: { findUnique: (...a: unknown[]) => saleFindUnique(...a) },
    paymentMethodSetting: { findMany: (...a: unknown[]) => paymentMethodFindMany(...a) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  },
}));
vi.mock("@/lib/auth", () => ({ checkAdminAuth: () => checkAdminAuth() }));

const { PATCH } = await import("./route");

function patch(body: unknown) {
  return PATCH(
    new Request("https://mone.example.com/api/admin/sales/sale_1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ id: "sale_1" }) }
  );
}

// 6,600円のメニュー、店頭割引なし、クーポン500円引き、クレジットで6,100円払った会計
const existingSale = {
  id: "sale_1",
  taxRate: 10,
  discountAmount: 0,
  couponDiscount: 500,
  totalAmount: 6100,
  items: [{ itemType: "MENU", menuId: "menu_1", quantity: 1, unitPrice: 6600 }],
  payments: [{ paymentMethod: "CREDIT", amount: 6100 }],
};

const menuItem = { itemType: "MENU", menuId: "menu_1", menuName: "カット", quantity: 1, unitPrice: 6600 };

beforeEach(() => {
  for (const fn of [saleFindUnique, saleUpdate, paymentMethodFindMany, paymentCreate, checkAdminAuth]) fn.mockReset();
  checkAdminAuth.mockResolvedValue({ error: null, user: { id: "admin" } });
  saleFindUnique.mockResolvedValue(existingSale);
  saleUpdate.mockResolvedValue({ id: "sale_1" });
  paymentMethodFindMany.mockImplementation(({ where }: { where: { code: { in: string[] } } }) =>
    Promise.resolve(
      ["CASH", "CREDIT", "QR", "KOHTSUKEI", "ID", "QUICPAY"]
        .filter((code) => where.code.in.includes(code))
        .map((code) => ({ code }))
    )
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("PATCH /api/admin/sales/[id]", () => {
  it("saves a sale paid by credit card (code CREDIT)", async () => {
    const res = await patch({ payments: [{ paymentMethod: "CREDIT", amount: 6100 }], note: "メモ" });
    expect(res.status).toBe(200);
    expect(saleUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ paymentMethod: "CREDIT", note: "メモ" }) })
    );
    expect(paymentCreate).toHaveBeenCalledWith({
      data: { saleId: "sale_1", paymentMethod: "CREDIT", amount: 6100, orderIndex: 0 },
    });
  });

  it("accepts every payment method set up in the admin, split across payments", async () => {
    const res = await patch({
      payments: [
        { paymentMethod: "QR", amount: 3000 },
        { paymentMethod: "KOHTSUKEI", amount: 3100 },
      ],
    });
    expect(res.status).toBe(200);
  });

  it("rejects a payment method that is not set up", async () => {
    const res = await patch({ payments: [{ paymentMethod: "CREDIT_CARD", amount: 6100 }] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("CREDIT_CARD");
    expect(saleUpdate).not.toHaveBeenCalled();
  });

  it("keeps a method this sale already used even if it is no longer set up", async () => {
    saleFindUnique.mockResolvedValue({ ...existingSale, payments: [{ paymentMethod: "OLD_METHOD", amount: 6100 }] });
    const res = await patch({ payments: [{ paymentMethod: "OLD_METHOD", amount: 6100 }] });
    expect(res.status).toBe(200);
  });

  it("recalculates totals tax-inclusive like registration, keeping the coupon discount", async () => {
    const res = await patch({
      items: [menuItem],
      discountAmount: 600,
      payments: [{ paymentMethod: "CREDIT", amount: 5500 }],
    });
    expect(res.status).toBe(200);
    // 6,600 − 600 − 500 = 5,500（税込）、うち消費税 5,500 × 10 ÷ 110 = 500
    expect(saleUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ subtotal: 6600, discountAmount: 600, totalAmount: 5500, taxAmount: 500 }),
      })
    );
  });

  it("refuses payments that do not add up to the recalculated total", async () => {
    // 外税で計算していた頃の合計（(6,600 − 600) × 1.1 = 6,600）では通らない
    const res = await patch({
      items: [menuItem],
      discountAmount: 600,
      payments: [{ paymentMethod: "CREDIT", amount: 6600 }],
    });
    expect(res.status).toBe(400);
    expect(saleUpdate).not.toHaveBeenCalled();
  });
});
