"use server";

import { getCurrentAuthUser } from "@/lib/auth/onboarding";
import { resolveNaverPlace, type NaverPlace } from "@/lib/naver-place";

export async function resolveGuesthouseMapLink(
  link: string,
): Promise<{ ok: true; place: NaverPlace } | { ok: false; message: string }> {
  if (!(await getCurrentAuthUser())) {
    return { ok: false, message: "로그인이 필요합니다." };
  }
  try {
    const place = await resolveNaverPlace(link);
    if (place) return { ok: true, place };
  } catch (error) {
    console.error("[resolveGuesthouseMapLink] failed", error);
  }
  return {
    ok: false,
    message: "이 링크에서 주소를 읽지 못했어요. 아래에 직접 입력해 주세요.",
  };
}
