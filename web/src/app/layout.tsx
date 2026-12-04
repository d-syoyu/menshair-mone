import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond } from "next/font/google";
import "./globals.css";
import Header from "../components/Header";
import Footer from "../components/Footer";
import FloatingButtons from "../components/FloatingPhoneButton";
import { SogaReturnButton } from "../components/SogaReturnButton";
import { getClosedDaysText } from "@/lib/business-settings";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#1a1a1a",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://www.mone.hair"),
  title: {
    default: "守口市の理容室・メンズカット | Men's hair MONE",
    template: "%s | Men's hair MONE",
  },
  description:
    "守口市八雲中町の理容室 Men's hair MONE（モネ）。メンズカット・シェービング・ヘッドスパを、完全予約制のプライベートサロンで。谷町線守口駅から徒歩圏内。",
  keywords: [
    "メンズサロン",
    "守口市",
    "守口 メンズカット",
    "ヘッドスパ",
    "シェービング",
    "理容室",
    "床屋",
    "男性専門",
    "プライベートサロン",
  ],
  authors: [{ name: "Men's hair MONE" }],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "ja_JP",
    url: "https://www.mone.hair",
    siteName: "Men's hair MONE",
    title: "守口市の理容室・メンズカット | Men's hair MONE",
    description:
      "守口市八雲中町の理容室 Men's hair MONE（モネ）。メンズカット・シェービング・ヘッドスパを、完全予約制のプライベートサロンで。谷町線守口駅から徒歩圏内。",
    images: [
      {
        url: "/og-image.jpg",
        width: 1200,
        height: 630,
        alt: "Men's hair MONE",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "守口市の理容室・メンズカット | Men's hair MONE",
    description:
      "守口市八雲中町の理容室 Men's hair MONE（モネ）。メンズカット・シェービング・ヘッドスパを、完全予約制のプライベートサロンで。谷町線守口駅から徒歩圏内。",
    images: ["/og-image.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined,
  },
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/favicon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // キャッシュ済み（タグ business-settings）。管理画面で定休日を変えると即時に破棄される
  const closedDaysText = await getClosedDaysText();

  return (
    <html lang="ja" className={`scroll-smooth ${cormorant.variable}`} data-scroll-behavior="smooth">
      <body className="flex flex-col min-h-screen">
        {/* JS が動かない環境では、スクロール表示のアニメーション対象を最初から見せる */}
        <noscript>
          <style>{"[data-reveal]{opacity:1!important;transform:none!important}"}</style>
        </noscript>
        <Header />
        <main className="flex-grow">
          {children}
        </main>
        <Footer closedDaysText={closedDaysText} />
        <FloatingButtons />
        <SogaReturnButton />
      </body>
    </html>
  );
}
