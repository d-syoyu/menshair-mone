// 再会計：取消した会計の明細・支払を、新規会計の画面の入力に置き直す。
// メニューは会計時の金額を引き継ぐ（新規会計の「金額の変更」と同じ扱い）。
// 今のメニュー・商品・支払方法に無いものは入れず、画面に知らせて選び直してもらう。

export interface RecheckoutSaleItem {
  itemType: "MENU" | "PRODUCT";
  menuId: string | null;
  menuName: string | null;
  productId: string | null;
  productName: string | null;
  quantity: number;
  unitPrice: number;
}

export interface RecheckoutPrefill {
  selectedMenuIds: string[];
  customMenuPrices: Record<string, number>;
  productQuantities: Record<string, number>;
  payments: Array<{ paymentMethod: string; amount: number }>;
  warnings: string[];
}

const yen = (n: number) => `¥${n.toLocaleString()}`;

export function buildRecheckoutPrefill(
  sale: { items: RecheckoutSaleItem[]; payments: Array<{ paymentMethod: string; amount: number }> },
  master: {
    menus: Array<{ id: string; name: string; price: number }>;
    products: Array<{ id: string; name: string; price: number }>;
    paymentMethodCodes: string[];
  }
): RecheckoutPrefill {
  const selectedMenuIds: string[] = [];
  const customMenuPrices: Record<string, number> = {};
  const productQuantities: Record<string, number> = {};
  const warnings: string[] = [];

  for (const item of sale.items) {
    if (item.itemType === "MENU") {
      const menu =
        master.menus.find((m) => m.id === item.menuId) ??
        (item.menuName ? master.menus.find((m) => m.name === item.menuName) : undefined);
      const label = item.menuName || "（名前なし）";
      if (!menu) {
        warnings.push(`メニュー「${label}」（${yen(item.unitPrice)}）は今のメニューにないため、選び直してください`);
        continue;
      }
      if (selectedMenuIds.includes(menu.id)) {
        warnings.push(`メニュー「${label}」が2回入っていたため、1回にしました`);
        continue;
      }
      selectedMenuIds.push(menu.id);
      // メニューの数量は1（新規会計と同じ）。数量があった時は単価×数量の金額にする
      customMenuPrices[menu.id] = item.unitPrice * item.quantity;
      continue;
    }

    const product =
      master.products.find((p) => p.id === item.productId) ??
      (item.productName ? master.products.find((p) => p.name === item.productName) : undefined);
    const label = item.productName || "（名前なし）";
    if (!product) {
      warnings.push(`商品「${label}」×${item.quantity} は今の商品にないため、選び直してください`);
      continue;
    }
    productQuantities[product.id] = (productQuantities[product.id] ?? 0) + item.quantity;
    if (product.price !== item.unitPrice) {
      warnings.push(`商品「${label}」の価格が、取消した会計（${yen(item.unitPrice)}）と今（${yen(product.price)}）で違います`);
    }
  }

  const payments = sale.payments.filter((p) => master.paymentMethodCodes.includes(p.paymentMethod));
  if (payments.length !== sale.payments.length) {
    warnings.push("今は使っていない支払方法があったため、支払は入れ直してください");
  }

  return {
    selectedMenuIds,
    customMenuPrices,
    productQuantities,
    payments: payments.length === sale.payments.length ? payments : [],
    warnings,
  };
}
