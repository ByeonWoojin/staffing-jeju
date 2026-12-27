"use server";

import { updateJobPost } from "@/app/owner/jobs/[id]/edit/actions";
import { getCurrentAuthUser, getProfileById } from "@/lib/auth/onboarding";
import sharp from "sharp";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getTodayDateStringInKorea, ASAP_WORK_START_DATE } from "@/lib/job-post-date-validation";
import { convertJobPost } from "@/lib/job-import/convert";
import { detectSource, instagramLinkDown, readSource } from "@/lib/job-import/source";
import {
  MIN_PERIODS,
  PARTY_KINDS,
  PostFieldsSchema,
  WORK_TASKS,
  RoleFieldsSchema,
  missingRequiredWithRoles,
  scheduleText,
  summarizeRoles,
  shiftsText,
  type ImportResult,
  type PostFields,
  type RoleFields,
} from "@/lib/job-import/standard";
import { createOwnerJobPost } from "@/app/onboarding/owner/job-post/actions";
import type { JobPostFormData } from "@/types/database";

const DAILY_LIMIT = 5;

async function getOwnerId() {
  const user = await getCurrentAuthUser();
  if (!user) return null;
  const profile = await getProfileById(user.id);
  return profile?.role === "owner" ? profile.id : null;
}

// 테스트 계정은 하루 횟수를 세지 않는다: 로컬 시드(@staffing.test)와 IMPORT_UNLIMITED_EMAILS(쉼표 구분)
async function isTestAccount() {
  const email = (await getCurrentAuthUser())?.email?.toLowerCase();
  if (!email) return false;
  const extra = (process.env.IMPORT_UNLIMITED_EMAILS ?? "").toLowerCase().split(",").map((e) => e.trim());
  return email.endsWith("@staffing.test") || extra.includes(email);
}

async function usedToday(ownerId: string) {
  if (await isTestAccount()) return 0;
  const { count, error } = await createSupabaseAdminClient()
    .from("job_post_imports")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", ownerId)
    .gte("created_at", `${getTodayDateStringInKorea()}T00:00:00+09:00`);
  if (error) throw new Error(`불러오기 횟수 조회에 실패했어요: ${error.message}`);
  return count ?? 0;
}

export async function getImportRemaining(): Promise<number> {
  const ownerId = await getOwnerId();
  return ownerId ? Math.max(0, DAILY_LIMIT - (await usedToday(ownerId))) : 0;
}

export type ImportResponse =
  | { ok: true; result: ImportResult; remaining: number; images: string[] }
  | { ok: false; reason: "login" | "limit" | "link" | "short" | "not_job" | "error"; message: string; remaining?: number };

export async function importJobPost(input: string): Promise<ImportResponse> {
  const ownerId = await getOwnerId();
  if (!ownerId) return { ok: false, reason: "login", message: "사장님 계정으로 로그인해 주세요." };

  const used = await usedToday(ownerId);
  if (used >= DAILY_LIMIT) {
    return { ok: false, reason: "limit", remaining: 0, message: "오늘 AI 불러오기를 다 썼어요. 내일 다시 쓰거나 직접 작성해 주세요." };
  }

  const source = await readSource(input);
  if (!source && detectSource(input.trim()) === "instagram" && (await instagramLinkDown())) {
    return { ok: false, reason: "link", remaining: DAILY_LIMIT - used, message: "지금은 인스타 링크 불러오기가 잠시 안 돼요. 인스타에서 글 내용을 복사해서 붙여넣어 주세요." };
  }
  if (!source) {
    return { ok: false, reason: "link", remaining: DAILY_LIMIT - used, message: "이 링크에서 글을 읽지 못했어요. 비공개 글이거나 아직 지원하지 않는 링크예요. 글 내용을 복사해서 붙여넣어 주세요." };
  }
  if (source.text.length < 30) {
    return { ok: false, reason: "short", remaining: DAILY_LIMIT - used, message: "내용이 너무 짧아요. 모집글 전체를 붙여넣어 주세요." };
  }

  // 횟수는 AI 를 부르기 전에 센다 (여러 번 동시에 눌러도 5회를 넘지 않게). 우리 쪽 오류로 실패하면 되돌린다.
  const admin = createSupabaseAdminClient();
  const { data: credit, error } = await admin
    .from("job_post_imports")
    .insert({ owner_id: ownerId, source: source.source })
    .select("id")
    .single();
  if (error) throw new Error(`불러오기 기록에 실패했어요: ${error.message}`);
  const remaining = DAILY_LIMIT - used - 1;

  try {
    const result = await convertJobPost(source.source, source.text.slice(0, 20000));
    if (!result.is_job_post || result.posts.length === 0) {
      return { ok: false, reason: "not_job", remaining, message: "모집글을 찾지 못했어요. 모집 내용이 담긴 글인지 확인해 주세요." };
    }
    return { ok: true, result, remaining, images: source.images.slice(0, 10) };
  } catch (e) {
    console.error("[importJobPost] convert failed", e);
    await admin.from("job_post_imports").delete().eq("id", credit.id);
    return { ok: false, reason: "error", remaining: remaining + 1, message: "AI가 글을 읽지 못했어요. 잠시 후 다시 시도하거나 직접 작성해 주세요." };
  }
}

// 표준 값 → 기존 칸. 상세·목록 화면이 아직 기존 칸을 읽기 때문에 같이 채운다.
const roleTasks = (p: PostFields) =>
  [...p.work_tasks.map((t) => WORK_TASKS[t]), p.work_content.trim()].filter(Boolean).join(", ");

function toLegacy(p: PostFields, roles: RoleFields[]): JobPostFormData {
  const workDays =
    p.schedule_type === "monthly"
      ? // ponytail: 한 달 N일 → 주 단위 근사치. 상세 화면이 표준 칸을 읽게 되면 지운다.
        Math.min(7, Math.max(1, Math.round(((p.monthly_work_days ?? 0) * 7) / 30)))
      : (p.work_days ?? 1);
  const offDays = p.schedule_type === "monthly" ? 7 - workDays : Math.min(6, p.off_days ?? 0);
  // 자리가 여럿이면 기존 칸에는 "자리: 내용 / 자리: 내용"으로 적는다.
  const perRole = (text: (r: PostFields) => string) =>
    roles.length > 1 ? roles.map((r) => `${r.tagline.trim()}: ${text({ ...p, ...r })}`).join(" / ") : text(p);
  return {
    // 목록·상세가 게하 이름과 지역을 따로 보여주므로 제목은 한 줄 소개만.
    title: p.tagline.trim(),
    recruit_count: p.recruit_count ?? 1,
    gender_condition: p.gender_condition,
    age_condition:
      p.age_min || p.age_max ? `${p.age_min ? `${p.age_min}세` : ""}~${p.age_max ? `${p.age_max}세` : ""}` : null,
    work_start_date: p.work_start_date ?? ASAP_WORK_START_DATE,
    min_work_period: p.min_work_period ? MIN_PERIODS[p.min_work_period] : "",
    work_content: perRole(roleTasks),
    work_time: perRole((r) => [scheduleText(r), shiftsText(r)].filter(Boolean).join(" ") || "협의"),
    work_days_per_week: workDays,
    off_days_per_week: offDays,
    stipend_type: p.has_stipend ? (p.stipend_description.trim() ? "custom" : "provided") : "none",
    stipend_description: p.stipend_description.trim() || null,
    provides_accommodation: true,
    provides_meal: Boolean(p.provides_meal),
    has_party: p.party_kind !== null && p.party_kind !== "none",
    party_description:
      p.party_kind && p.party_kind !== "none"
        ? `${PARTY_KINDS[p.party_kind]}${p.party_required === null ? "" : p.party_required ? " · 스탭 참여 필수" : " · 스탭 참여 자유"}`
        : null,
    is_urgent: p.is_urgent,
    preferred_conditions: p.preferred_conditions.trim() || null,
    caution: p.caution.trim() || null,
    extra_info: null,
    description: [p.intro_vibe.trim(), p.intro_daily.trim()].filter(Boolean).join("\n\n") || null,
  };
}

export async function publishStandardJobPost(
  fields: PostFields,
  roleList: RoleFields[],
  redirectPath?: string | null,
  // 있으면 새로 올리지 않고 이 모집글을 고친다 (모집글 수정).
  jobPostId?: string,
  // 사장님이 고른 사진: 원문 사진 주소 또는 직접 올린 파일 (새로 올릴 때만).
  photos: (string | File)[] = [],
) {
  const ownerId = await getOwnerId();
  if (!ownerId) return { ok: false as const, message: "사장님 계정으로 로그인해 주세요." };

  const common = PostFieldsSchema.parse(fields);
  const roles = RoleFieldsSchema.array().max(10).parse(roleList);
  const multi = roles.length > 1;
  // 대표값(목록·필터용)은 자리들에서 계산. 자리별 원래 값은 roles 칸에 그대로.
  const p: PostFields = multi ? { ...common, ...summarizeRoles(roles), tagline: common.tagline } : common;
  const missing = missingRequiredWithRoles(common, multi ? roles : []);
  if (missing.length > 0) {
    return { ok: false as const, message: `${missing.map((m) => m.label).join(", ")}을(를) 채워주세요.` };
  }

  const { data: gh, error } = await createSupabaseAdminClient()
    .from("guesthouses")
    .select("name, region")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error || !gh) return { ok: false as const, message: "게스트하우스 정보를 먼저 등록해 주세요." };

  const legacy = toLegacy(p, multi ? roles : []);
  const standard = {
    roles: multi ? roles : [],
    tagline: p.tagline.trim(),
    age_min: p.age_min,
    age_max: p.age_max,
    schedule_type: p.schedule_type,
    monthly_work_days: p.schedule_type === "monthly" ? p.monthly_work_days : null,
    schedule_flexible: p.schedule_flexible,
    work_shifts: p.work_shifts,
    daily_hours: p.daily_hours.trim() || null,
    work_tasks: p.work_tasks,
    meal_types: p.provides_meal ? p.meal_types : [],
    party_kind: p.party_kind,
    party_required: p.party_kind === "none" ? null : p.party_required,
    room_type: p.room_type,
    room_gender_separated: p.room_gender_separated,
    perks: p.perks,
    intro_vibe: p.intro_vibe.trim() || null,
    intro_daily: p.intro_daily.trim() || null,
  };

  if (jobPostId) {
    // 기존 수정 액션이 권한 확인·변경 기록·캐시 갱신을 한다. 표준 칸은 그 뒤에 덮어쓴다.
    // ponytail: 두 번 나눠 쓰므로 원자적이지 않다. 두 번째가 실패하면 자리 카드만 예전 값으로 남는다.
    const updated = await updateJobPost(jobPostId, legacy);
    if (!updated.success) return { ok: false as const, message: updated.message };
    const { error: stdError } = await createSupabaseAdminClient()
      .from("job_posts")
      .update(standard)
      .eq("id", jobPostId)
      .eq("owner_id", ownerId);
    if (stdError) return { ok: false as const, message: "일부 내용을 저장하지 못했어요. 다시 시도해 주세요." };
    return { ok: true as const, redirectTo: redirectPath ?? "/owner/jobs" };
  }

  const result = await createOwnerJobPost(legacy, redirectPath, standard);
  if (result.jobPostId && photos.length > 0) await savePhotos(ownerId, result.jobPostId, photos, p.tagline);
  // 게시 후에는 기존 수정 폼이 아니라 대시보드로 간다 (수정은 거기서).
  return { ok: true as const, ...result, redirectTo: redirectPath ?? "/owner" };
}

// 원문 사진을 받아 긴 변 1600px webp 로 줄여 저장한다. 사진 하나가 실패해도 게시는 그대로 둔다.
// 주소는 브라우저에서 오므로 카페·인스타 이미지 서버만 받는다 (그 밖의 주소로 서버가 요청하지 않게).
const PHOTO_HOSTS = /(^|\.)(pstatic\.net|cdninstagram\.com|fbcdn\.net)$/;
async function savePhotos(ownerId: string, jobPostId: string, photos: (string | File)[], alt: string) {
  const admin = createSupabaseAdminClient();
  let order = 0;
  for (const photo of photos.slice(0, 5)) {
    try {
      const bytes = typeof photo === "string" ? await fetchPhoto(photo) : photo.size <= 10 * 1024 * 1024 ? await photo.arrayBuffer() : null;
      if (!bytes) continue;
      // sharp 가 이미지가 아니면 실패하므로 파일 종류는 따로 믿지 않는다.
      const body = await sharp(Buffer.from(bytes))
        .rotate()
        .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      const path = `job-posts/${jobPostId}/${crypto.randomUUID()}.webp`;
      const { error } = await admin.storage.from("job-post-images").upload(path, body, { contentType: "image/webp" });
      if (error) throw error;
      const { error: rowError } = await admin
        .from("job_post_photos")
        .insert({ job_post_id: jobPostId, owner_id: ownerId, photo_path: path, alt_text: alt, sort_order: order });
      if (rowError) {
        await admin.storage.from("job-post-images").remove([path]);
        throw rowError;
      }
      order += 1;
    } catch (e) {
      console.error("[publishStandardJobPost] photo import failed", e);
    }
  }
}

async function fetchPhoto(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || !PHOTO_HOSTS.test(url.hostname)) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  return res.ok && res.headers.get("content-type")?.startsWith("image/") ? res.arrayBuffer() : null;
}
