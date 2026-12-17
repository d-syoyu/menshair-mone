'use client';

// 管理画面で、支払方法のコードを表示名にする（POS設定の名前を使う）。
// 以前は画面ごとに決め打ちの一覧（CREDIT_CARD など）を持っていて、
// POS設定のコード（CREDIT・QR など）が表示名にならなかった。

import { useEffect, useState } from 'react';

export interface PaymentMethodOption {
  code: string;
  displayName: string;
  isActive: boolean;
  displayOrder: number;
}

export function usePaymentMethods() {
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/payment-methods')
      .then((res) => (res.ok ? res.json() : { paymentMethods: [] }))
      .then((data) => {
        if (!cancelled) setMethods(Array.isArray(data.paymentMethods) ? data.paymentMethods : []);
      })
      .catch(() => {
        // 名前が取れなくても、コードのまま表示する
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const labelOf = (code: string) => methods.find((m) => m.code === code)?.displayName ?? code;

  return { methods, labelOf };
}
