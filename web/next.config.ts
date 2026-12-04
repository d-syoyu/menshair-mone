import type { NextConfig } from "next";

// 旧サイト（Wix の mone0601.com）の URL を、内容の近い mone.hair のページへ移す。
// Vercel のドメイン設定の転送はパスをそのまま引き継ぐため、旧ページの多くが
// mone.hair で 404 になっていた。ここで種類ごとに行き先を決め、残りはトップへ送る。
const LEGACY_HOST = [{ type: "host" as const, value: "(?:www\\.)?mone0601\\.com" }];
const SITE = "https://www.mone.hair";
const legacyRedirect = (source: string, path: string) => ({
  source,
  has: LEGACY_HOST,
  destination: `${SITE}${path}`,
  permanent: true,
});

const legacySiteRedirects = [
  legacyRedirect("/", "/"),
  legacyRedirect("/menu", "/menu"),
  legacyRedirect("/:prefix(.+menu)", "/menu"), // 例: /脱毛menu
  legacyRedirect("/service-page/:slug*", "/menu"),
  legacyRedirect("/book-online/:slug*", "/booking"),
  legacyRedirect("/salon-info", "/about"),
  legacyRedirect("/schedule", "/about"),
  legacyRedirect("/style", "/gallery"),
  legacyRedirect("/blog/:slug*", "/news"),
  legacyRedirect("/post/:slug*", "/news"),
  legacyRedirect("/:path*", "/"),
];

const nextConfig: NextConfig = {
  async redirects() {
    return legacySiteRedirects;
  },
  reactCompiler: true,
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 31536000,
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'prod-files-secure.s3.us-west-2.amazonaws.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '*.notion.so',
        port: '',
        pathname: '/**',
      },
    ],
    // ローカル画像を許可
    localPatterns: [
      {
        pathname: '/api/image-proxy',
        search: '**',
      },
      {
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;
