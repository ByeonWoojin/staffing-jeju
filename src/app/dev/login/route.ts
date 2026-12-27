import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/server";
import { getPostLoginDestination } from "@/lib/auth/onboarding";

// 로컬 전용 테스트 로그인: /dev/login?as=owner-new | owner | staff
// next dev + 로컬 Supabase(127.0.0.1/localhost)일 때만 동작하고, 그 외에는 404.
// 계정은 `node --env-file=.env.development.local scripts/dev-seed-local.mjs`가 만든다.
const ACCOUNTS = {
  "owner-new": "owner-new@staffing.test",
  owner: "owner@staffing.test",
  staff: "staff@staffing.test",
} as const;

function isLocalDev() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return (
    process.env.NODE_ENV === "development" &&
    /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url) &&
    Boolean(process.env.DEV_TEST_PASSWORD)
  );
}

export async function GET(request: NextRequest) {
  if (!isLocalDev()) return new NextResponse("Not found", { status: 404 });

  const as = request.nextUrl.searchParams.get("as") as keyof typeof ACCOUNTS | null;
  if (!as || !(as in ACCOUNTS)) {
    const links = Object.keys(ACCOUNTS)
      .map((key) => `<li><a href="/dev/login?as=${key}">${key}</a> (${ACCOUNTS[key as keyof typeof ACCOUNTS]})</li>`)
      .join("");
    return new NextResponse(
      `<!DOCTYPE html><meta charset="utf-8"><title>테스트 로그인</title><body style="font-family:system-ui;padding:32px"><h1>로컬 테스트 로그인</h1><ul style="line-height:2">${links}</ul><p>owner-new: 가입 직후(역할 선택부터) · owner: 게하·공고 등록됨 · staff: 스탭</p>`,
      { headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }

  const { supabase, applyCookies } = createSupabaseRouteHandlerClient(request);
  const { data, error } = await supabase.auth.signInWithPassword({
    email: ACCOUNTS[as],
    password: process.env.DEV_TEST_PASSWORD!,
  });
  if (error || !data.user) {
    return new NextResponse(`로그인 실패: ${error?.message ?? "unknown"} — 시드 스크립트를 먼저 실행하세요.`, { status: 500 });
  }

  const destination = await getPostLoginDestination(data.user.id);
  return applyCookies(NextResponse.redirect(new URL(destination, request.url)));
}
