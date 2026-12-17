// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const saleFindUnique = vi.fn();
const reservationFindUnique = vi.fn();
const checkAdminAuth = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    sale: { findUnique: (...a: unknown[]) => saleFindUnique(...a) },
    reservation: { findUnique: (...a: unknown[]) => reservationFindUnique(...a) },
  },
}));
vi.mock("@/lib/auth", () => ({ checkAdminAuth: () => checkAdminAuth() }));

const { GET } = await import("./route");

const get = () => GET(new Request("https://mone.example.com") as never, { params: Promise.resolve({ id: "sale_1" }) });

const cancelledSale = {
  id: "sale_1",
  saleNumber: "SALE-20261217-001",
  paymentStatus: "CANCELLED",
  userId: "u_1",
  customerName: "山田",
  customerPhone: null,
  saleDate: new Date("2026-12-17T00:00:00Z"),
  saleTime: "11:00",
  note: null,
  discountAmount: 0,
  couponDiscount: 500,
  coupon: { id: "cp_1", code: "WELCOME", name: "初回" },
  cancelledReservationId: "res_1",
  items: [{ itemType: "MENU", menuId: "m_cut", menuName: "カット", productId: null, productName: null, quantity: 1, unitPrice: 5000 }],
  payments: [{ paymentMethod: "CREDIT", amount: 4500 }],
};

const reservation = {
  id: "res_1",
  status: "CONFIRMED",
  sale: null,
  user: { id: "u_1", name: "山田", phone: null, email: null },
  items: [],
};

beforeEach(() => {
  for (const fn of [saleFindUnique, reservationFindUnique, checkAdminAuth]) fn.mockReset();
  checkAdminAuth.mockResolvedValue({ error: null, user: { id: "admin_1", role: "ADMIN" } });
  saleFindUnique.mockResolvedValue(cancelledSale);
  reservationFindUnique.mockResolvedValue(reservation);
});

describe("GET /api/admin/sales/[id]/recheckout", () => {
  it("returns the cancelled sale's contents and its reservation, ready to check out again", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sale).toMatchObject({
      saleNumber: "SALE-20261217-001",
      saleDate: "2026-12-17",
      couponDiscount: 500,
      items: [expect.objectContaining({ menuId: "m_cut", unitPrice: 5000 })],
      payments: [{ paymentMethod: "CREDIT", amount: 4500 }],
    });
    expect(body.reservation).toMatchObject({ id: "res_1", status: "CONFIRMED" });
    expect(body.reservation).not.toHaveProperty("sale");
    expect(body.reservationNotice).toBeNull();
  });

  it("refuses when the reservation already has another sale, so the same sale is not registered twice", async () => {
    reservationFindUnique.mockResolvedValue({ ...reservation, status: "COMPLETED", sale: { saleNumber: "SALE-20261217-002" } });
    const res = await get();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("SALE-20261217-002");
  });

  it("checks out without the reservation when it was cancelled afterwards", async () => {
    reservationFindUnique.mockResolvedValue({ ...reservation, status: "CANCELLED" });
    const body = await (await get()).json();
    expect(body.reservation).toBeNull();
    expect(body.reservationNotice).toContain("確定の状態ではない");
  });

  it("only works from a cancelled sale", async () => {
    saleFindUnique.mockResolvedValue({ ...cancelledSale, paymentStatus: "PAID" });
    const res = await get();
    expect(res.status).toBe(409);
  });
});
