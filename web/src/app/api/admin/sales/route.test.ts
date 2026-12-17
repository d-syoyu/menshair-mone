// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const reservationFindUnique = vi.fn();
const paymentMethodFindMany = vi.fn();
const transaction = vi.fn();
const checkAdminAuth = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn().mockResolvedValue({ id: "admin_1" }) },
    sale: { findFirst: vi.fn().mockResolvedValue(null) },
    settings: { findUnique: vi.fn().mockResolvedValue({ value: "10" }) },
    paymentMethodSetting: { findMany: (...a: unknown[]) => paymentMethodFindMany(...a) },
    reservation: { findUnique: (...a: unknown[]) => reservationFindUnique(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));
vi.mock("@/lib/auth", () => ({ checkAdminAuth: () => checkAdminAuth() }));
vi.mock("@/lib/coupon-validation", () => ({ validateCoupon: vi.fn() }));

const { POST } = await import("./route");

function create(body: Record<string, unknown>) {
  return POST(
    new Request("https://mone.example.com/api/admin/sales", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        items: [{ itemType: "MENU", menuId: "m_cut", menuName: "カット", unitPrice: 6600 }],
        payments: [{ paymentMethod: "CREDIT", amount: 6600 }],
        saleDate: "2026-12-17",
        saleTime: "11:00",
        ...body,
      }),
    }) as never
  );
}

beforeEach(() => {
  for (const fn of [reservationFindUnique, paymentMethodFindMany, transaction, checkAdminAuth]) fn.mockReset();
  checkAdminAuth.mockResolvedValue({ error: null, user: { id: "admin_1", role: "ADMIN" } });
  paymentMethodFindMany.mockImplementation(({ where }: { where: { code: { in: string[] } } }) =>
    Promise.resolve(["CASH", "CREDIT"].filter((code) => where.code.in.includes(code)).map((code) => ({ code })))
  );
  transaction.mockRejectedValue(new Error("stop before writing"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/admin/sales guards", () => {
  it("refuses a payment method that is not set up", async () => {
    const res = await create({ payments: [{ paymentMethod: "CREDIT_CARD", amount: 6600 }] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("CREDIT_CARD");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("refuses a second checkout on a reservation that already has a sale", async () => {
    reservationFindUnique.mockResolvedValue({ status: "COMPLETED", sale: { saleNumber: "SALE-20261217-001" } });
    const res = await create({ reservationId: "res_1" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("SALE-20261217-001");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("refuses a checkout from a cancelled reservation", async () => {
    reservationFindUnique.mockResolvedValue({ status: "CANCELLED", sale: null });
    const res = await create({ reservationId: "res_1" });
    expect(res.status).toBe(409);
  });

  it("lets a reservation freed by a cancelled sale be checked out again", async () => {
    reservationFindUnique.mockResolvedValue({ status: "CONFIRMED", sale: null });
    await create({ reservationId: "res_1" });
    // 書き込みまで進む（このテストでは書き込みの手前で止めている）
    expect(transaction).toHaveBeenCalled();
  });
});
