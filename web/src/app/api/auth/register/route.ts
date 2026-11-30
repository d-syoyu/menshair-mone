// src/app/api/auth/register/route.ts
// 会員登録API - 名前・電話番号・メールアドレスを登録

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { name, phone, email } = body;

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
