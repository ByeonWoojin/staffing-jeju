import type { NextConfig } from "next";

function getSupabaseHostname() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return undefined;

  try {
    return new URL(supabaseUrl).hostname;
  } catch {
    return undefined;
  }
}

const supabaseHostname = getSupabaseHostname();

const nextConfig: NextConfig = {
  devIndicators: false, // 로컬에서 왼쪽 아래 Next.js 표시를 숨긴다
  turbopack: {
    root: process.cwd(),
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "30mb",
    },
  },
  images: supabaseHostname
    ? {
        // 로컬 Supabase(127.0.0.1)는 http 라 최적화 서버가 받지 못한다. 로컬에서만 원본을 그대로 쓴다.
        unoptimized: ["127.0.0.1", "localhost"].includes(supabaseHostname),
        remotePatterns: [
          {
            protocol: "https",
            hostname: supabaseHostname,
            pathname: "/storage/v1/object/public/**",
          },
        ],
      }
    : undefined,
};

export default nextConfig;
