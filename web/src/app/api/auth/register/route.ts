// src/app/api/auth/register/route.ts
// 会員登録API - 名前・電話番号・メールアドレスを登録

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { clientIp, sameOriginRequest, withinRateLimit } from "@/lib/login-guard";

// 同じ接続元（IP）からの登録は1時間に5回まで。家族で同じ回線から登録しても足りる数
const REGISTER_LIMIT_PER_IP = 5;
const REGISTER_WINDOW_SECONDS = 60 * 60;

/** 人には見えない入力欄。ボットは見えている欄をすべて埋めるので、ここに値があればボットとみなす */
const HONEYPOT_FIELD = "website";

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

export async function POST(request: Request) {
  // MONË のページから送られた登録だけを受ける（プログラムから直接送るボットを断る）
  if (!sameOriginRequest(request)) {
    return NextResponse.json({ error: "このページから登録してください" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { name, phone, email } = body;

    // ボットよけの欄に値がある時は、何も登録せず、成功と同じ答えを返す（ボットに見破らせない）
    if (typeof body?.[HONEYPOT_FIELD] === "string" && body[HONEYPOT_FIELD].trim() !== "") {
      return NextResponse.json({ success: true });
    }

    if (!(await withinRateLimit("register:ip", clientIp(request.headers), REGISTER_LIMIT_PER_IP, REGISTER_WINDOW_SECONDS))) {
      return NextResponse.json(
        { error: "短い時間に何度も登録が行われました。しばらく経ってからお試しください。" },
        { status: 429 }
      );
    }

    // バリデーション
    if (!email) {
      return NextResponse.json(
        { error: "メールアドレスは必須です" },
        { status: 400 }
      );
    }

    if (!name) {
      return NextResponse.json(
        { error: "お名前は必須です" },
        { status: 400 }
      );
    }

    if (!phone) {
      return NextResponse.json(
        { error: "電話番号は必須です" },
        { status: 400 }
      );
    }

    // メールアドレスの形式チェック
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: "有効なメールアドレスを入力してください" },
        { status: 400 }
      );
    }

    // 電話番号の形式チェック（日本の電話番号）
    const phoneRegex = /^[0-9-]{10,14}$/;
    if (!phoneRegex.test(phone.replace(/\s/g, ""))) {
      return NextResponse.json(
        { error: "有効な電話番号を入力してください" },
        { status: 400 }
      );
    }

    // 既存のメールアドレスなら、何も変えない。
    // この API はログイン前に誰でも呼べるので、ここで名前・電話番号を書き換えると、
    // メールアドレスを知っているだけで他人の情報を変えられてしまう。
    // 本人はこのあと届くログインリンクでログインし、マイページで情報を直せる。
    // 答えは新規登録と同じにして、そのアドレスが登録済みかどうかを外から分からないようにする。
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (!existingUser) {
      try {
        await prisma.user.create({
          data: {
            email,
            name,
            phone,
            role: "CUSTOMER",
          },
        });
      } catch (error) {
        // 同じアドレスの登録が同時に届いた時（一意制約の違反）は、既存のときと同じ扱いにする
        if (!isUniqueConstraintError(error)) throw error;
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "登録に失敗しました。しばらく経ってからお試しください。" },
      { status: 500 }
    );
  }
}
