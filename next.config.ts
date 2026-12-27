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
        // Vercel 이미지 최적화 무료 한도를 넘으면 새 사진이 402로 깨진다. 업로드할 때 이미 webp로 줄이니 원본을 그대로 쓴다.
        // ponytail: 예전에 올린 큰 PNG는 원본 크기로 내려간다. 트래픽이 커지면 Supabase 이미지 변환이나 유료 최적화로 바꾼다.
        unoptimized: true,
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
