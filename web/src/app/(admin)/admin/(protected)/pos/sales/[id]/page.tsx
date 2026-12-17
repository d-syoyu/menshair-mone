'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { usePaymentMethods } from '@/lib/use-payment-methods';
import {
  ArrowLeft,
  Edit2,
  Trash2,
  Ban,
  RotateCcw,
  History,
  Calendar,
  Clock,
  User,
  Phone,
  Mail,
  CreditCard,
  Receipt,
  FileText,
  AlertTriangle,
  Check,
  X,
} from 'lucide-react';

interface SaleItem {
  id: string;
  itemType: 'MENU' | 'PRODUCT';
  menuId: string | null;
  menuName: string | null;
  productId: string | null;
  productName: string | null;
  category: string | null;
  duration: number | null;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

interface Payment {
  id: string;
  paymentMethod: string;
  amount: number;
}

interface AuditLog {
  id: string;
  action: string;
  changedField: string | null;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  createdAt: string;
}

interface Sale {
  id: string;
  saleNumber: string;
  customerName: string | null;
  customerPhone: string | null;
  saleDate: string;
  saleTime: string;
  subtotal: number;
  taxAmount: number;
  taxRate: number;
  discountAmount: number;
  couponDiscount: number;
  coupon: { id: string; code: string; name: string } | null;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  note: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  cancelledReservationId: string | null;
  auditLogs: AuditLog[];
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  reservation: {
    id: string;
    date: string;
    startTime: string;
    status: string;
  } | null;
  items: SaleItem[];
  payments: Payment[];
  createdByUser: {
    id: string;
    name: string | null;
  } | null;
}

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: '未払い',
  PAID: '支払済',
  REFUNDED: '返金済',
  CANCELLED: '取消済み',
};

const PAYMENT_STATUS_STYLES: Record<string, string> = {
  PENDING: 'bg-yellow-100 text-yellow-700',
  PAID: 'bg-green-100 text-green-700',
  REFUNDED: 'bg-blue-100 text-blue-700',
  CANCELLED: 'bg-gray-100 text-gray-500',
};

export default function SaleDetailPage() {
  const params = useParams();
  const router = useRouter();
  const saleId = params.id as string;

  const [sale, setSale] = useState<Sale | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const { labelOf } = usePaymentMethods();

  useEffect(() => {
    fetchSale();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saleId]);

  const fetchSale = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/sales/${saleId}`);
      if (!res.ok) {
        if (res.status === 404) {
          setError('会計が見つかりません');
          return;
        }
        throw new Error('データの取得に失敗しました');
      }
      const data = await res.json();
      setSale(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'エラーが発生しました');
    } finally {
      setIsLoading(false);
    }
  };

  const showSuccess = (message: string) => {
    setSuccess(message);
    setTimeout(() => setSuccess(null), 3000);
  };

  const showError = (message: string) => {
    setError(message);
    setTimeout(() => setError(null), 5000);
  };

  const handleDelete = async () => {
    try {
      const res = await fetch(`/api/admin/sales/${saleId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'エラーが発生しました');
      }
      router.push('/admin/pos/sales');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'エラーが発生しました');
      setIsDeleteModalOpen(false);
    }
  };

  // 取消（SOGAと同じく、会計は消さずに取消済みとして残す）
  const handleCancel = async () => {
    if (!cancelReason.trim()) {
      showError('取消理由を入力してください');
      return;
    }
    setIsCancelling(true);
    try {
      const res = await fetch(`/api/admin/sales/${saleId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: cancelReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'エラーが発生しました');
      }
      setIsCancelModalOpen(false);
      setCancelReason('');
      await fetchSale();
      showSuccess('会計を取り消しました。直した内容で登録するときは「再会計」を押してください');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'エラーが発生しました');
    } finally {
      setIsCancelling(false);
    }
  };

  const describeAudit = (log: AuditLog) => {
    if (log.action === 'CANCEL') return `取消（理由：${log.reason ?? ''}）`;
    if (log.changedField === 'payments') {
      const pretty = (v: string | null) =>
        (v ?? '')
          .split(', ')
          .filter(Boolean)
          .map((part) => {
            const [code, amount] = part.split(':');
            return `${labelOf(code)} ¥${Number(amount).toLocaleString()}`;
          })
          .join(' + ');
      return `支払方法を変更：${pretty(log.oldValue)} → ${pretty(log.newValue)}`;
    }
    if (log.changedField === 'note') return '備考を変更';
    return log.changedField ? `${log.changedField}を変更` : log.action;
  };

  const formatPrice = (price: number) => `¥${price.toLocaleString()}`;

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  };

  const formatDateTime = (dateStr: string) => {
    const date = new Date(dateStr);
    return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 text-gray-900 pt-24 pb-20">
        <div className="container-wide max-w-4xl mx-auto px-4">
          <div className="p-12 text-center text-gray-500">読み込み中...</div>
        </div>
      </div>
    );
  }

  if (!sale) {
    return (
      <div className="min-h-screen bg-gray-50 text-gray-900 pt-24 pb-20">
        <div className="container-wide max-w-4xl mx-auto px-4">
          <div className="p-12 text-center">
            <AlertTriangle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-500 mb-4">会計が見つかりません</p>
            <Link
              href="/admin/pos/sales"
              className="inline-flex items-center gap-2 text-[var(--color-accent)] hover:bg-[var(--color-accent)]/10 rounded-lg px-3 py-2 transition-colors min-h-[44px]"
            >
              <ArrowLeft className="w-5 h-5" />
              会計履歴に戻る
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 pt-24 pb-20">
      <div className="container-wide max-w-4xl mx-auto px-4">
        {/* Header */}
        <div className="mb-8">
          <Link
            href="/admin/pos/sales"
            className="inline-flex items-center gap-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors mb-4 px-3 py-2 -ml-3 min-h-[44px]"
          >
            <ArrowLeft className="w-5 h-5" />
            会計履歴に戻る
          </Link>
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-2xl font-medium mb-2">会計詳細</h1>
              <div className="flex items-center gap-3">
                <span className="text-lg text-gray-600">{sale.saleNumber}</span>
                <span
                  className={`px-3 py-1 text-sm rounded-full ${
                    PAYMENT_STATUS_STYLES[sale.paymentStatus] || 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {PAYMENT_STATUS_LABELS[sale.paymentStatus] || sale.paymentStatus}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {sale.paymentStatus === 'PAID' && (
                <>
                  <Link
                    href={`/admin/pos/sales/${sale.id}/edit`}
                    className="inline-flex items-center gap-2 px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                  >
                    <Edit2 className="w-4 h-4" />
                    支払方法・備考
                  </Link>
                  <button
                    onClick={() => setIsCancelModalOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <Ban className="w-4 h-4" />
                    取消
                  </button>
                </>
              )}
              {sale.paymentStatus === 'CANCELLED' && (
                <Link
                  href={`/admin/pos/sales/new?from=${sale.id}`}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[var(--color-accent)] text-white rounded-lg hover:opacity-90 transition-opacity"
                >
                  <RotateCcw className="w-4 h-4" />
                  再会計
                </Link>
              )}
              {sale.paymentStatus === 'PENDING' && (
                <button
                  onClick={() => setIsDeleteModalOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  削除
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Notifications */}
          {success && (
            <div className="mb-4 p-4 bg-green-50 text-green-700 rounded-lg flex items-center gap-2">
              <Check className="w-5 h-5" />
              {success}
            </div>
          )}
          {error && (
            <div className="mb-4 p-4 bg-red-50 text-red-700 rounded-lg flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" />
              {error}
            </div>
          )}

        {sale.paymentStatus === 'CANCELLED' && (
          <div className="mb-4 p-4 bg-gray-100 text-gray-700 rounded-lg">
            <p className="font-medium flex items-center gap-2">
              <Ban className="w-5 h-5" />
              この会計は取り消されています（売上には含みません）
            </p>
            {sale.cancelReason && <p className="mt-1 ml-7 text-sm">理由：{sale.cancelReason}</p>}
            {sale.cancelledAt && <p className="ml-7 text-sm text-gray-500">取消日時：{formatDateTime(sale.cancelledAt)}</p>}
            <p className="mt-1 ml-7 text-sm text-gray-500">直した内容で登録するときは「再会計」を押してください。</p>
          </div>
        )}

        <div className="space-y-6">
          {/* Sale Info Card */}
          <div className="bg-white rounded-xl shadow-sm p-6">
            <h2 className="text-lg font-medium mb-4 flex items-center gap-2">
              <Receipt className="w-5 h-5 text-[var(--color-gold)]" />
              会計情報
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex items-center gap-3">
                <Calendar className="w-5 h-5 text-gray-400" />
                <div>
                  <p className="text-sm text-gray-500">売上日</p>
                  <p className="font-medium">{formatDate(sale.saleDate)}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Clock className="w-5 h-5 text-gray-400" />
                <div>
                  <p className="text-sm text-gray-500">時刻</p>
                  <p className="font-medium">{sale.saleTime}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Customer Info Card */}
          <div className="bg-white rounded-xl shadow-sm p-6">
            <h2 className="text-lg font-medium mb-4 flex items-center gap-2">
              <User className="w-5 h-5 text-[var(--color-gold)]" />
              顧客情報
            </h2>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <User className="w-5 h-5 text-gray-400" />
                <div>
                  <p className="text-sm text-gray-500">顧客名</p>
                  <p className="font-medium">
                    {sale.customerName || sale.user?.name || '名前未登録'}
                  </p>
                </div>
              </div>
              {(sale.customerPhone || sale.user?.phone) && (
                <div className="flex items-center gap-3">
                  <Phone className="w-5 h-5 text-gray-400" />
                  <div>
                    <p className="text-sm text-gray-500">電話番号</p>
                    <p className="font-medium">{sale.customerPhone || sale.user?.phone}</p>
                  </div>
                </div>
              )}
              {sale.user?.email && (
                <div className="flex items-center gap-3">
                  <Mail className="w-5 h-5 text-gray-400" />
                  <div>
                    <p className="text-sm text-gray-500">メールアドレス</p>
                    <p className="font-medium">{sale.user.email}</p>
                  </div>
                </div>
              )}
              {sale.reservation && (
                <div className="mt-4 p-3 bg-gray-50 rounded-lg">
                  <p className="text-sm text-gray-500 mb-1">紐付け予約</p>
                  <Link
                    href={`/admin/reservations`}
                    className="text-[var(--color-accent)] hover:underline"
                  >
                    {new Date(sale.reservation.date).toLocaleDateString('ja-JP')} {sale.reservation.startTime}
                  </Link>
                </div>
              )}
            </div>
          </div>

          {/* Items Card */}
          <div className="bg-white rounded-xl shadow-sm p-6">
            <h2 className="text-lg font-medium mb-4 flex items-center gap-2">
              <FileText className="w-5 h-5 text-[var(--color-gold)]" />
              明細
            </h2>
            <div className="space-y-3">
              {sale.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between py-2 border-b border-gray-100 last:border-0"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 text-xs rounded ${
                          item.itemType === 'MENU'
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-purple-100 text-purple-700'
                        }`}
                      >
                        {item.itemType === 'MENU' ? 'メニュー' : '商品'}
                      </span>
                      <span className="font-medium">
                        {item.itemType === 'MENU' ? item.menuName : item.productName}
                      </span>
                    </div>
                    {item.category && (
                      <p className="text-sm text-gray-500 mt-1">{item.category}</p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-medium">{formatPrice(item.subtotal)}</p>
                    <p className="text-sm text-gray-500">
                      {formatPrice(item.unitPrice)} × {item.quantity}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Payment Summary Card */}
          <div className="bg-white rounded-xl shadow-sm p-6">
            <h2 className="text-lg font-medium mb-4 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-[var(--color-gold)]" />
              支払情報
            </h2>

            {/* Amount Summary */}
            <div className="space-y-2 mb-6">
              <div className="flex items-center justify-between">
                <span className="text-gray-600">小計</span>
                <span>{formatPrice(sale.subtotal)}</span>
              </div>
              {sale.discountAmount > 0 && (
                <div className="flex items-center justify-between text-red-600">
                  <span>割引</span>
                  <span>-{formatPrice(sale.discountAmount)}</span>
                </div>
              )}
              {sale.couponDiscount > 0 && (
                <div className="flex items-center justify-between text-red-600">
                  <span>クーポン割引{sale.coupon ? `（${sale.coupon.code}）` : ''}</span>
                  <span>-{formatPrice(sale.couponDiscount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-sm text-gray-500">
                <span>（うち消費税 {sale.taxRate}%）</span>
                <span>{formatPrice(sale.taxAmount)}</span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-gray-200">
                <span className="text-lg font-medium">合計</span>
                <span className="text-2xl text-[var(--color-gold)] font-medium">
                  {formatPrice(sale.totalAmount)}
                </span>
              </div>
            </div>

            {/* Payment Methods */}
            <div className="pt-4 border-t border-gray-100">
              <p className="text-sm font-medium text-gray-700 mb-3">支払方法</p>
              <div className="space-y-2">
                {sale.payments.map((payment) => (
                  <div
                    key={payment.id}
                    className="flex items-center justify-between p-3 bg-gray-50 rounded-lg"
                  >
                    <span className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-gray-400" />
                      {labelOf(payment.paymentMethod)}
                    </span>
                    <span className="font-medium">{formatPrice(payment.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Note Card */}
          {sale.note && (
            <div className="bg-white rounded-xl shadow-sm p-6">
              <h2 className="text-lg font-medium mb-4">備考</h2>
              <p className="text-gray-600 whitespace-pre-wrap">{sale.note}</p>
            </div>
          )}

          {/* History */}
          {sale.auditLogs && sale.auditLogs.length > 0 && (
            <div className="bg-white rounded-xl shadow-sm p-6">
              <h2 className="text-lg font-medium mb-4 flex items-center gap-2">
                <History className="w-5 h-5 text-[var(--color-gold)]" />
                変更履歴
              </h2>
              <ul className="space-y-2 text-sm">
                {sale.auditLogs.map((log) => (
                  <li key={log.id} className="flex gap-3">
                    <span className="text-gray-400 whitespace-nowrap">{formatDateTime(log.createdAt)}</span>
                    <span className="text-gray-700">{describeAudit(log)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Metadata */}
          <div className="text-sm text-gray-400 space-y-1">
            <p>作成日時: {formatDateTime(sale.createdAt)}</p>
            {sale.createdByUser && (
              <p>作成者: {sale.createdByUser.name || '不明'}</p>
            )}
            <p>更新日時: {formatDateTime(sale.updatedAt)}</p>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
        {isDeleteModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => setIsDeleteModalOpen(false)}
             />
            <div className="relative bg-white rounded-lg shadow-xl w-full max-w-sm md:max-w-md mx-4">
              <div className="p-6">
                <div className="flex items-center justify-center w-12 h-12 mx-auto mb-4 bg-red-100 rounded-full">
                  <AlertTriangle className="w-6 h-6 text-red-600" />
                </div>
                <h3 className="text-lg font-medium text-center mb-2">削除の確認</h3>
                <p className="text-gray-500 text-center mb-6">
                  会計「{sale.saleNumber}」を削除してもよろしいですか？
                </p>
                <div className="flex justify-center gap-3">
                  <button
                    onClick={() => setIsDeleteModalOpen(false)}
                    className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                  >
                    キャンセル
                  </button>
                  <button
                    onClick={handleDelete}
                    className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
                  >
                    削除する
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      {/* Cancel Modal */}
        {isCancelModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => !isCancelling && setIsCancelModalOpen(false)}
             />
            <div className="relative bg-white rounded-lg shadow-xl w-full max-w-sm md:max-w-md mx-4">
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-medium">会計の取消</h3>
                  <button
                    onClick={() => setIsCancelModalOpen(false)}
                    disabled={isCancelling}
                    className="p-1 text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <p className="text-sm text-gray-600 mb-2">
                  会計「{sale.saleNumber}」を取り消します。会計は消えずに「取消済み」として残り、売上から外れます。
                </p>
                <ul className="text-sm text-gray-500 mb-4 list-disc ml-5 space-y-1">
                  {sale.reservation && <li>予約は「確定」に戻り、もう一度その予約から会計できます</li>}
                  {sale.couponDiscount > 0 && <li>クーポンの利用回数を戻します</li>}
                  <li>金額や明細を直すときは、取消のあと「再会計」で登録し直します</li>
                </ul>
                <label className="block text-sm font-medium text-gray-700 mb-1">取消理由（必須）</label>
                <textarea
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="例：金額の入力間違い"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg bg-white text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-[var(--color-accent)] mb-4"
                />
                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => setIsCancelModalOpen(false)}
                    disabled={isCancelling}
                    className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                  >
                    やめる
                  </button>
                  <button
                    onClick={handleCancel}
                    disabled={isCancelling || !cancelReason.trim()}
                    className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors disabled:opacity-50"
                  >
                    {isCancelling ? '取り消し中...' : '取り消す'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
