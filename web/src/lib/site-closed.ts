// SOGA への移行（切り替え 2027-01-01）のあと、このサイトを止める。
// 環境変数 MONE_SITE_CLOSED=1 で有効（Vercel で設定して再デプロイ。外して再デプロイすれば元に戻る）。
//
// - ページ：移行中のお知らせ（503）。管理画面だけは見られる（戻すかどうかを決めるまでの確認用）。
// - API：読み取り（GET・HEAD）は通す。書き込みは 503（予約・会員登録・ログインのメール・管理画面での変更・SB の通知など）。
//   管理者のパスワードでのログイン・ログアウトだけは通す。
// - 定期処理（リマインド・ニュースレター・Notion の更新）：何もせず 200（SOGA から同じメールが届くので二重にしない）。

export type ClosedSiteDecision = "pass" | "skip-cron" | "reject-write" | "closed-page";

export function siteClosed(env: Record<string, string | undefined> = process.env): boolean {
  return env.MONE_SITE_CLOSED === "1";
}

const ADMIN_AUTH_WRITES = new Set(["/api/auth/callback/credentials", "/api/auth/signout"]);

export function decideClosedSite(method: string, pathname: string): ClosedSiteDecision {
  const readOnly = method === "GET" || method === "HEAD";
  if (pathname.startsWith("/api/cron/")) return "skip-cron";
  // 管理者のログイン・ログアウトだけは書き込みでも通す（閉じたあとも管理画面を見られるように）。
  if (ADMIN_AUTH_WRITES.has(pathname)) return "pass";
  if (pathname.startsWith("/api/")) return readOnly ? "pass" : "reject-write";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return readOnly ? "pass" : "reject-write";
  return readOnly ? "closed-page" : "reject-write";
}

export const CLOSED_MESSAGE = "ただいまシステムの移行中です。しばらくしてから https://mone.hair を開き直してください。";

export const CLOSED_PAGE_HTML = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>men's hair MONE</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#1f2321;color:#e8ebe9;
font-family:"Hiragino Sans","Noto Sans JP",sans-serif;padding:24px;box-sizing:border-box}main{max-width:520px;text-align:center;line-height:1.9}
h1{font-weight:400;letter-spacing:.2em;font-size:20px;margin:0 0 24px}a{color:#8fbf9f}</style></head>
<body><main><h1>men's hair MONE</h1><p>ただいまシステムの移行中です。<br>しばらくしてから <a href="https://mone.hair">mone.hair</a> を開き直してください。</p>
<p>ご予約の変更・キャンセルはお電話でも承ります。</p></main></body></html>`;
