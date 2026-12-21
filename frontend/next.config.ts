import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

function resolveApiOrigin(): string | null {
  const raw =
    process.env.NEXT_PUBLIC_API_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "";
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

const isHttpsSite = (process.env.NEXT_PUBLIC_SITE_URL ?? "").startsWith(
  "https://",
);

function buildContentSecurityPolicy(): string {
  const apiOrigin = resolveApiOrigin();
  const connectSources = [
    "'self'",
    ...(apiOrigin ? [apiOrigin] : []),
    ...(!isProd ? ["http://localhost:*", "http://127.0.0.1:*", "ws://localhost:*"] : []),
  ];

  const scriptSources = [
    "'self'",
    "'unsafe-inline'",
    ...(!isProd ? ["'unsafe-eval'"] : []),
  ];

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "frame-src 'self' https://www.google.com https://maps.google.com",
    "form-action 'self'",
    "img-src 'self' data: blob: https://res.cloudinary.com",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${scriptSources.join(" ")}`,
    `connect-src ${connectSources.join(" ")}`,
    ...(isProd && isHttpsSite ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: buildContentSecurityPolicy() },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  { key: "X-DNS-Prefetch-Control", value: "on" },
  ...(isProd && isHttpsSite
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

const NO_STORE_HEADERS = [
  { key: "Cache-Control", value: "no-store, max-age=0" },
];

const IMMUTABLE_ASSET_HEADERS = [
  { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  experimental: {
    agentFeedback: true,
    optimizePackageImports: ["lucide-react", "echarts"],
  },
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 86_400,
    deviceSizes: [640, 750, 828, 1080, 1200, 1440, 1920],
    imageSizes: [32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/**",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
      {
        source: "/(login|lupa-kata-sandi|reset-kata-sandi|spg|admin|superadmin)",
        headers: NO_STORE_HEADERS,
      },
      {
        source: "/(spg|admin|superadmin)/:path*",
        headers: NO_STORE_HEADERS,
      },
      {
        source: "/(images|shapes)/:path*",
        headers: IMMUTABLE_ASSET_HEADERS,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
