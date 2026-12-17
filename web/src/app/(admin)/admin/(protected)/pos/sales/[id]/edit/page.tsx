'use client';

// 会計の「支払方法・備考」の変更（SOGAにならい、支払済みの会計の明細・金額は変えない）。
// 金額や明細を直すときは、会計を取り消してから再会計する。変更は会計の変更履歴に残る。

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Save, AlertTriangle, Plus, Trash2, CreditCard, FileText } from 'lucide-react';
import { usePaymentMethods } from '@/lib/use-payment-methods';

interface SaleItem {
  id: string;
  itemType: 'MENU' | 'PRODUCT';
  menuName: string | null;
  productName: string | null;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

interface PaymentEntry {
  paymentMethod: string;
  amount: number;
}

interface Sale {
  id: string;
  saleNumber: string;
  customerName: string | null;
  subtotal: number;
  discountAmount: number;
  couponDiscount: number;
  totalAmount: number;
  paymentStatus: string;
  note: string | null;
  items: SaleItem[];
  payments: PaymentEntry[];
}

const formatPrice = (price: number) => `¥${price.toLocaleString()}`;

export default function EditSalePage() {
  const params = useParams();
  const router = useRouter();
  const saleId = params.id as string;
  const { methods, labelOf } = usePaymentMethods();

  const [sale, setSale] = useState<Sale | null>(null);
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [note, setNote] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/admin/sales/${saleId}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'データの取得に失敗しました');
        if (cancelled) return;
        setSale(data);
        setPayments(data.payments.map((p: PaymentEntry) => ({ paymentMethod: p.paymentMethod, amount: p.amount })));
        setNote(data.note || '');
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'エラーが発生しました');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [saleId]);

  // 選べる支払方法：有効なもの＋この会計で使っているもの（あとで無効にしていても残す）
  const selectableMethods = methods.filter(
    (m) => m.isActive || sale?.payments.some((p) => p.paymentMethod === m.code)
  );
  const paymentTotal = payments.reduce((sum, p) => sum + p.amount, 0);
  const totalAmount = sale?.totalAmount ?? 0;

  const updatePayment = (index: number, patch: Partial<PaymentEntry>) => {
    setPayments((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const fillRemaining = (index: number) => {
    const others = payments.reduce((sum, p, i) => (i === index ? sum : sum + p.amount), 0);
    updatePayment(index, { amount: Math.max(0, totalAmount - others) });
  };

  const handleSubmit = async () => {
    setError(null);
    if (paymentTotal !== totalAmount) {
      setError(`支払総額が合計金額と一致しません（支払: ${formatPrice(paymentTotal)}, 合計: ${formatPrice(totalAmount)}）`);
      return;
    }
    if (payments.some((p) => p.amount <= 0)) {
      setError('支払金額は1円以上を入力してください');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/admin/sales/${saleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payments, note }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '会計の更新に失敗しました');
      router.push(`/admin/pos/sales/${saleId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '会計の更新に失敗しました');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 text-gray-900 pt-24 pb-20">
        <div className="container-wide max-w-3xl mx-auto px-4">
          <div className="p-12 text-center text-gray-500">読み込み中...</div>
        </div>
      </div>
    );
  }

  if (!sale) {
    return (
      <div className="min-h-screen bg-gray-50 text-gray-900 pt-24 pb-20">
        <div className="container-wide max-w-3xl mx-auto px-4">
          <div className="p-12 text-center">
            <AlertTriangle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-500 mb-4">{error || '会計が見つかりません'}</p>
            <Link href="/admin/pos/sales" className="text-[var(--color-accent)] hover:underline">
              会計履歴に戻る
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isPaid = sale.paymentStatus === 'PAID';

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 pt-24 pb-20">
      <div className="container-wide max-w-3xl mx-auto px-4">
        <div className="mb-8">
          <Link
            href={`/admin/pos/sales/${saleId}`}
            className="inline-flex items-center gap-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors mb-4 px-3 py-2 -ml-3 min-h-[44px]"
          >
            <ArrowLeft className="w-5 h-5" />
            会計詳細に戻る
          </Link>
          <h1 className="text-2xl font-medium mb-2">支払方法・備考の変更</h1>
          <p className="text-gray-600">{sale.saleNumber}　{sale.customerName || '名前未登録'}</p>
        </div>

        {error && (
          <div className="mb-4 p-4 bg-red-50 text-red-700 rounded-lg flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 flex-shrink-0" />
            {error}
          </div>
        )}

        {!isPaid ? (
          <div className="p-4 bg-gray-100 text-gray-700 rounded-lg">
            この会計は変更できません（支払済みの会計だけ変更できます）。
          </div>
        ) : (
          <div className="space-y-6">
            {/* 明細（変更不可） */}
            <div className="bg-white rounded-xl shadow-sm p-6">
              <h2 className="text-lg font-medium mb-2 flex items-center gap-2">
                <FileText className="w-5 h-5 text-[var(--color-gold)]" />
                明細
              </h2>
              <p className="text-sm text-gray-500 mb-4">
                明細や金額は変更できません。直すときは、会計詳細で「取消」してから「再会計」してください。
              </p>
              <div className="space-y-2 text-sm">
                {sale.items.map((item) => (
                  <div key={item.id} className="flex justify-between">
                    <span className="text-gray-700">
                      {item.itemType === 'MENU' ? item.menuName : item.productName}
                      {item.quantity > 1 && ` ×${item.quantity}`}
                    </span>
                    <span>{formatPrice(item.subtotal)}</span>
                  </div>
                ))}
                {sale.discountAmount > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>割引</span>
                    <span>-{formatPrice(sale.discountAmount)}</span>
                  </div>
                )}
                {sale.couponDiscount > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>クーポン割引</span>
                    <span>-{formatPrice(sale.couponDiscount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-gray-200 text-base font-medium">
                  <span>合計（税込）</span>
                  <span className="text-[var(--color-gold)]">{formatPrice(totalAmount)}</span>
                </div>
              </div>
            </div>

            {/* 支払方法 */}
            <div className="bg-white rounded-xl shadow-sm p-6">
              <h2 className="text-lg font-medium mb-4 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-[var(--color-gold)]" />
                支払方法
              </h2>
              <div className="space-y-3">
                {payments.map((payment, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <select
                      value={payment.paymentMethod}
                      onChange={(e) => updatePayment(index, { paymentMethod: e.target.value })}
                      className="flex-1 min-w-0 px-3 py-2 border border-gray-200 rounded-lg bg-white text-gray-900 focus:outline-none focus:border-[var(--color-accent)]"
                    >
                      {!selectableMethods.some((m) => m.code === payment.paymentMethod) && (
                        <option value={payment.paymentMethod}>{labelOf(payment.paymentMethod)}</option>
                      )}
                      {selectableMethods.map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.displayName}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      value={payment.amount}
                      onChange={(e) => updatePayment(index, { amount: parseInt(e.target.value) || 0 })}
                      className="w-28 px-3 py-2 border border-gray-200 rounded-lg bg-white text-gray-900 text-right focus:outline-none focus:border-[var(--color-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => fillRemaining(index)}
                      className="px-2 py-2 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg whitespace-nowrap"
                    >
                      残額
                    </button>
                    {payments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPayments((prev) => prev.filter((_, i) => i !== index))}
                        className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                        aria-label="この支払を削除"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  setPayments((prev) => [...prev, { paymentMethod: selectableMethods[0]?.code ?? 'CASH', amount: 0 }])
                }
                className="mt-3 inline-flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                <Plus className="w-4 h-4" />
                支払方法を追加
              </button>
              <div className="mt-4 flex justify-between text-sm">
                <span className="text-gray-600">支払合計</span>
                <span className={paymentTotal === totalAmount ? 'text-green-600 font-medium' : 'text-red-600 font-medium'}>
                  {formatPrice(paymentTotal)}
                  {paymentTotal !== totalAmount &&
                    `（${paymentTotal > totalAmount ? `${formatPrice(paymentTotal - totalAmount)} 多い` : `${formatPrice(totalAmount - paymentTotal)} 不足`}）`}
                </span>
              </div>
            </div>

            {/* 備考 */}
            <div className="bg-white rounded-xl shadow-sm p-6">
              <h2 className="text-lg font-medium mb-4">備考</h2>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="メモを入力してください"
                className="w-full px-3 py-2 border border-gray-200 rounded-lg bg-white text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <Link
                href={`/admin/pos/sales/${saleId}`}
                className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              >
                やめる
              </Link>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting || paymentTotal !== totalAmount}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[var(--color-accent)] text-white rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                <Save className="w-5 h-5" />
                {isSubmitting ? '保存中...' : '保存する'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
