# 会計の取消・再会計（SOGA方式）2026-12-17

## なぜ変えたか

- 会計編集の画面とAPIが、支払方法のコードや税の計算（外税）を古い仕様のまま持っていて、保存すると失敗したり、手で変えたメニュー金額が定価に戻ったりした。
- SOGA（homepagesoga）は、支払済の会計の明細・金額を直さず、「取消 → 再会計」で登録し直す。変更の記録も残す。MONËもこれに合わせた。

## 仕組み

| 操作 | API | できること |
|------|-----|-----------|
| 支払方法・備考の変更 | `PATCH /api/admin/sales/[id]` | 支払済の会計の支払内訳（合計は会計の合計と同じ）と備考だけ。明細・割引・クーポン・合計などを送ると400。変更は `SaleAuditLog`（UPDATE）に残る |
| 取消 | `POST /api/admin/sales/[id]/cancel` | 支払済だけ。理由は必須。`CANCELLED` にし、予約の紐付けを外して `cancelledReservationId` に残す。予約が「来店済み」なら「確定」に戻す。クーポンの利用を戻す。`SaleAuditLog`（CANCEL）に残る |
| 再会計 | `GET /api/admin/sales/[id]/recheckout` → 新規会計画面 `?from=[id]` | 取消済みの会計の内容（メニューの金額、商品、割引、クーポン、支払）を新規会計画面に入れる。元の予約に別の会計があれば409 |
| 削除 | `DELETE /api/admin/sales/[id]` | 未払い（PENDING）で変更履歴のない会計だけ |
| 新規会計 | `POST /api/admin/sales` | 同じ予約に2つ目の会計は409。取消済み・無断キャンセルの予約も409。使えない支払方法は400 |

売上（ダッシュボード・レポート）と「初回来店」の判定は、支払済の会計だけを数える。

## 本番に流すSQL

列と表を足すだけ。既存のデータは変えない。**コードを本番に出す前に流す**（Prismaは `Sale` の全部の列を読むので、列がないまま新しいコードが動くと、会計まわりがすべて失敗する）。本番への書き込みは、ユーザーの了承を得てから行う。

```sql
ALTER TABLE "Sale" ADD COLUMN "cancelReason" TEXT,
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelledReservationId" TEXT;

CREATE TABLE "SaleAuditLog" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "changedField" TEXT,
    "oldValue" TEXT,
    "newValue" TEXT,
    "reason" TEXT,
    "actedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SaleAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SaleAuditLog_saleId_idx" ON "SaleAuditLog"("saleId");
CREATE INDEX "Sale_cancelledReservationId_idx" ON "Sale"("cancelledReservationId");

ALTER TABLE "SaleAuditLog" ADD CONSTRAINT "SaleAuditLog_saleId_fkey"
  FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

このSQLを流した後の本番と `prisma/schema.prisma` の差が無いことは、`prisma migrate diff` で確かめた（"No difference detected"）。
