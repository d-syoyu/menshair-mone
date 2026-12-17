import { describe, expect, it } from "vitest";
import { buildRecheckoutPrefill, type RecheckoutSaleItem } from "./sale-recheckout";

const menus = [
  { id: "m_cut", name: "カット", price: 6600 },
  { id: "m_spa", name: "ヘッドスパ", price: 5500 },
];
const products = [{ id: "p_wax", name: "ワックス", price: 2200 }];
const paymentMethodCodes = ["CASH", "CREDIT", "QR"];

const menuItem = (over: Partial<RecheckoutSaleItem>): RecheckoutSaleItem => ({
  itemType: "MENU",
  menuId: null,
  menuName: null,
  productId: null,
  productName: null,
  quantity: 1,
  unitPrice: 0,
  ...over,
});

describe("buildRecheckoutPrefill", () => {
  it("keeps the price the menu was sold at, not today's list price", () => {
    const prefill = buildRecheckoutPrefill(
      {
        items: [menuItem({ menuId: "m_cut", menuName: "カット", unitPrice: 5000 })],
        payments: [{ paymentMethod: "CREDIT", amount: 5000 }],
      },
      { menus, products, paymentMethodCodes }
    );
    expect(prefill.selectedMenuIds).toEqual(["m_cut"]);
    expect(prefill.customMenuPrices).toEqual({ m_cut: 5000 });
    expect(prefill.payments).toEqual([{ paymentMethod: "CREDIT", amount: 5000 }]);
    expect(prefill.warnings).toEqual([]);
  });

  it("finds a menu by name when the sale has no menu ID", () => {
    const prefill = buildRecheckoutPrefill(
      { items: [menuItem({ menuName: "ヘッドスパ", unitPrice: 5500 })], payments: [] },
      { menus, products, paymentMethodCodes }
    );
    expect(prefill.selectedMenuIds).toEqual(["m_spa"]);
  });

  it("tells the owner about menus and products that are no longer on sale instead of dropping them silently", () => {
    const prefill = buildRecheckoutPrefill(
      {
        items: [
          menuItem({ menuId: "m_gone", menuName: "旧メニュー", unitPrice: 3000 }),
          { ...menuItem({}), itemType: "PRODUCT", productId: "p_gone", productName: "旧商品", quantity: 2, unitPrice: 1000 },
        ],
        payments: [{ paymentMethod: "CASH", amount: 5000 }],
      },
      { menus, products, paymentMethodCodes }
    );
    expect(prefill.selectedMenuIds).toEqual([]);
    expect(prefill.productQuantities).toEqual({});
    expect(prefill.warnings).toHaveLength(2);
    expect(prefill.warnings[0]).toContain("旧メニュー");
    expect(prefill.warnings[1]).toContain("旧商品");
  });

  it("warns when a product's price changed since the cancelled sale", () => {
    const prefill = buildRecheckoutPrefill(
      {
        items: [{ ...menuItem({}), itemType: "PRODUCT", productId: "p_wax", productName: "ワックス", quantity: 2, unitPrice: 2000 }],
        payments: [{ paymentMethod: "CASH", amount: 4000 }],
      },
      { menus, products, paymentMethodCodes }
    );
    expect(prefill.productQuantities).toEqual({ p_wax: 2 });
    expect(prefill.warnings[0]).toContain("¥2,000");
    expect(prefill.warnings[0]).toContain("¥2,200");
  });

  it("asks to re-enter payments when one of them used a method no longer in use", () => {
    const prefill = buildRecheckoutPrefill(
      {
        items: [menuItem({ menuId: "m_cut", unitPrice: 6600 })],
        payments: [
          { paymentMethod: "CREDIT_CARD", amount: 3300 },
          { paymentMethod: "CASH", amount: 3300 },
        ],
      },
      { menus, products, paymentMethodCodes }
    );
    expect(prefill.payments).toEqual([]);
    expect(prefill.warnings.some((w) => w.includes("支払"))).toBe(true);
  });
});
