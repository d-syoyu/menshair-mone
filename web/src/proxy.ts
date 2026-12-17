// src/proxy.ts
// MONË - Route Protection Proxy
// Validate the Auth.js JWT before treating a request as authenticated.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { SESSION_COOKIE_NAME, SESSION_COOKIE_SECURE } from "@/lib/auth-constants";
import { adminTokenFresh } from "@/lib/admin-session";
import { CLOSED_MESSAGE, CLOSED_PAGE_HTML, decideClosedSite, siteClosed } from "@/lib/site-closed";

// 以前の matcher（ログインの確認が要るパス）。移行後に止めるため matcher はすべてのパスに広げた。
const AUTH_GUARDED = /^\/(?:login|register|booking|mypage|admin|api\/admin)(?:\/|$)/;

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (siteClosed()) {
    const decision = decideClosedSite(request.method, pathname);
    if (decision === "skip-cron") return NextResponse.json({ skipped: "site closed" });
    if (decision === "reject-write") return NextResponse.json({ error: CLOSED_MESSAGE }, { status: 503 });
    if (decision === "closed-page") {
      return new NextResponse(CLOSED_PAGE_HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
  }
  if (!AUTH_GUARDED.test(pathname)) return NextResponse.next();

  const token = await getToken({
    req: request,
    secret: process.env.AUTH_SECRET,
    salt: SESSION_COOKIE_NAME,
    cookieName: SESSION_COOKIE_NAME,
    secureCookie: SESSION_COOKIE_SECURE,
  });
  const isLoggedIn = !!token?.sub;
  // 管理者のログインは12時間まで。DBでの確認（取り消し・権限の変更）は各ページ・APIの auth() で行う
  const isAdmin = isLoggedIn && adminTokenFresh(token);

  // 認証ページ（顧客用ログイン・登録）
  const isAuthPage = pathname.startsWith("/login") || pathname.startsWith("/register");

  // スタッフログインページ
  const isAdminLoginPage = pathname === "/admin/login";

  // 顧客専用ページ
  const isCustomerPage = pathname.startsWith("/booking") || pathname.startsWith("/mypage");

  // 管理者専用ページ（ログインページを除く）
  const isAdminPage = pathname.startsWith("/admin") && !isAdminLoginPage;

  // 管理者専用API
  const isAdminAPI = pathname.startsWith("/api/admin");

  // 顧客認証ページにアクセス時、既にログインしていればリダイレクト
  if (isAuthPage && isLoggedIn) {
    return NextResponse.redirect(new URL("/mypage", request.url));
  }

  // スタッフログインページにアクセス時、管理者としてログイン済みならリダイレクト
  if (isAdminLoginPage && isAdmin) {
    return NextResponse.redirect(new URL("/admin", request.url));
  }

  // 顧客ページにアクセス時、未ログインならログインページへ
  if (isCustomerPage && !isLoggedIn) {
    const callbackUrl = encodeURIComponent(pathname);
    return NextResponse.redirect(new URL(`/login?callbackUrl=${callbackUrl}`, request.url));
  }

  // 管理者ページにアクセス時、未認証または管理者でなければスタッフログインページへ
  // ページ側でも権限を再確認する
  if (isAdminPage && !isAdmin) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }

  // 管理者APIにアクセス時、未認証または管理者でなければ403エラー
  if (isAdminAPI && !isAdmin) {
    return NextResponse.json({ error: "権限がありません" }, { status: 403 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\.(?:ico|png|jpg|jpeg|gif|svg|webp|avif|woff2?|txt|xml|json)$).*)"],
};
