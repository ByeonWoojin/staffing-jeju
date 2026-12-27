// 표준 공고 형식 (docs/JOB_POST_STANDARD.md): AI 변환 결과·확인 폼·저장이 같은 모양을 쓴다.
import { z } from "zod";
import { JEJU_REGION_OPTIONS } from "@/lib/labels";
import { ASAP_WORK_START_DATE, getTodayDateStringInKorea, isValidDateString } from "@/lib/job-post-date-validation";

// 입도일: 바로 입도이거나, 오늘부터 1년 안의 실제 날짜.
export function startDateOk(d: string | null) {
  if (d === ASAP_WORK_START_DATE) return true;
  if (!d || !isValidDateString(d)) return false;
  const today = getTodayDateStringInKorea();
  return d >= today && d <= `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
}

export const WORK_TASKS = {
  room_cleaning: "객실 청소",
  laundry: "침구·세탁",
  checkin: "체크인·응대",
  breakfast: "조식",
  common_area: "공용공간 정리",
  party_host: "파티 진행",
  bar_cafe: "바·카페",
  reservation: "예약 관리",
} as const;
export const MEAL_TYPES = {
  breakfast: "조식",
  lunch: "점심",
  dinner: "저녁",
  staff_meal: "스탭밀",
  free_ingredients: "식재료 자유",
} as const;
export const PERKS = {
  vehicle: "차량·자전거",
  washer: "세탁기",
  tour: "투어·체험",
  flight: "항공권·교통비",
  pickup: "공항 픽업",
} as const;
export const MIN_PERIODS = {
  "2w": "2주 이상",
  "1m": "1개월 이상",
  "2m": "2개월 이상",
  "3m": "3개월 이상",
  negotiable: "협의",
} as const;
export const ROOM_TYPES = { private: "개인실", double: "2인실", dorm: "다인실" } as const;
export const PARTY_KINDS = { none: "없음", party: "파티", potluck: "포틀럭" } as const;
export const GENDERS = { any: "무관", female: "여성", male: "남성" } as const;

const keys = <T extends Record<string, string>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export const ShiftSchema = z.object({
  label: z.string(),
  start: z.string(),
  end: z.string().nullable(),
});

export const PostFieldsSchema = z.object({
  tagline: z.string(),
  recruit_count: z.number().int().nullable(),
  gender_condition: z.enum(keys(GENDERS)),
  age_min: z.number().int().nullable(),
  age_max: z.number().int().nullable(),
  is_urgent: z.boolean(),
  work_start_date: z.string().nullable(),
  min_work_period: z.enum(keys(MIN_PERIODS)).nullable(),
  schedule_type: z.enum(["cycle", "monthly"]).nullable(),
  work_days: z.number().int().nullable(),
  off_days: z.number().int().nullable(),
  monthly_work_days: z.number().int().nullable(),
  schedule_flexible: z.boolean(),
  work_shifts: z.array(ShiftSchema),
  daily_hours: z.string(),
  work_tasks: z.array(z.enum(keys(WORK_TASKS))),
  work_content: z.string(),
  room_type: z.enum(keys(ROOM_TYPES)).nullable(),
  room_gender_separated: z.boolean().nullable(),
  provides_meal: z.boolean().nullable(),
  meal_types: z.array(z.enum(keys(MEAL_TYPES))),
  has_stipend: z.boolean().nullable(),
  stipend_description: z.string(),
  party_kind: z.enum(keys(PARTY_KINDS)).nullable(),
  party_required: z.boolean().nullable(),
  perks: z.array(z.enum(keys(PERKS))),
  intro_vibe: z.string(),
  intro_daily: z.string(),
  preferred_conditions: z.string(),
  caution: z.string(),
});
export type PostFields = z.infer<typeof PostFieldsSchema>;
export type FieldKey = keyof PostFields;

export const ImportResultSchema = z.object({
  is_job_post: z.boolean(),
  // 자리가 여러 개일 때 모집글 전체의 한 줄 소개 (자리별 tagline 은 자리 이름).
  post_tagline: z.string(),
  guesthouse: z.object({
    name: z.string().nullable(),
    region: z.enum(JEJU_REGION_OPTIONS).nullable(),
  }),
  posts: z.array(
    z.object({
      fields: PostFieldsSchema,
      // 확실하지 않은 칸만 적는다 (found 는 생략).
      uncertain: z.array(
        z.object({
          field: PostFieldsSchema.keyof(),
          // ask: 원문이 두 가지로 읽혀 사장님께 묻는다 (화면에서 질문으로 보여준다)
          status: z.enum(["inferred", "missing", "ask"]),
          evidence: z.string().nullable(),
        }),
      ),
    }),
  ),
  notes: z.string(),
});
export type ImportResult = z.infer<typeof ImportResultSchema>;
export type ImportedPost = ImportResult["posts"][number];

export const EMPTY_POST: PostFields = {
  tagline: "",
  recruit_count: null,
  gender_condition: "any",
  age_min: null,
  age_max: null,
  is_urgent: false,
  work_start_date: null,
  min_work_period: null,
  schedule_type: "cycle",
  work_days: null,
  off_days: null,
  monthly_work_days: null,
  schedule_flexible: false,
  work_shifts: [],
  daily_hours: "",
  work_tasks: [],
  work_content: "",
  room_type: null,
  room_gender_separated: null,
  provides_meal: null,
  meal_types: [],
  has_stipend: null,
  stipend_description: "",
  party_kind: null,
  party_required: null,
  perks: [],
  intro_vibe: "",
  intro_daily: "",
  preferred_conditions: "",
  caution: "",
};

// 게시 전에 꼭 있어야 하는 칸. 빠지면 확인 화면에서 그 칸을 짚어준다.
export function missingRequired(p: PostFields): { field: FieldKey; label: string }[] {
  const out: { field: FieldKey; label: string }[] = [];
  const need = (ok: boolean, field: FieldKey, label: string) => {
    if (!ok) out.push({ field, label });
  };
  need(p.tagline.trim().length > 0, "tagline", "한 줄 소개");
  need((p.recruit_count ?? 0) >= 1, "recruit_count", "모집 인원");
  need(startDateOk(p.work_start_date), "work_start_date", "입도일");
  need(Boolean(p.min_work_period), "min_work_period", "최소 기간");
  need(
    p.schedule_type === "monthly"
      ? (p.monthly_work_days ?? 0) >= 1
      : (p.work_days ?? 0) >= 1 && p.off_days !== null,
    p.schedule_type === "monthly" ? "monthly_work_days" : "work_days",
    "근무 패턴",
  );
  need(p.work_tasks.length > 0 || p.work_content.trim().length > 0, "work_tasks", "업무");
  need(p.provides_meal !== null, "provides_meal", "식사");
  need(p.party_kind !== null, "party_kind", "파티");
  return out;
}

export function scheduleText(p: PostFields) {
  if (p.schedule_type === "monthly") return p.monthly_work_days ? `한 달 ${p.monthly_work_days}일 근무` : "";
  return p.work_days && p.off_days !== null ? `${p.work_days}일 근무 · ${p.off_days}일 휴무` : "";
}

export function shiftsText(p: PostFields) {
  if (p.work_shifts.length === 0) return p.daily_hours ? `하루 ${p.daily_hours}` : "";
  return p.work_shifts
    .map((s) => `${s.label ? `${s.label} ` : ""}${s.start}~${s.end ?? ""}`)
    .join(", ");
}

// ── 한 모집글 안의 여러 자리 ─────────────────────────────────
// 게하 하나에 모집글은 1개. 자리가 2개 이상이면 자리마다 달라지는 칸만 roles 에 담고,
// 나머지(입도일·숙소·식사·파티 종류·복지·소개)는 모집글 공통 칸을 쓴다.
export const ROLE_KEYS = [
  "tagline", "recruit_count", "gender_condition", "age_min", "age_max", "min_work_period",
  "schedule_type", "work_days", "off_days", "monthly_work_days", "schedule_flexible",
  "work_shifts", "daily_hours", "work_tasks", "work_content", "has_stipend",
  "stipend_description", "party_required",
] as const satisfies readonly FieldKey[];
export type RoleKey = (typeof ROLE_KEYS)[number];
export type RoleFields = Pick<PostFields, RoleKey>;
export const RoleFieldsSchema = PostFieldsSchema.pick(
  Object.fromEntries(ROLE_KEYS.map((k) => [k, true])) as { [K in RoleKey]: true },
);

export const pickRole = (p: PostFields): RoleFields =>
  Object.fromEntries(ROLE_KEYS.map((k) => [k, p[k]])) as RoleFields;

const PERIOD_ORDER = ["2w", "1m", "2m", "3m", "negotiable"] as const;

// 자리들 → 모집글 대표값 (목록·필터·기존 칸용). 자리별 원래 값은 roles 에 그대로 남는다.
export function summarizeRoles(roles: RoleFields[]): RoleFields {
  const first = roles[0];
  const genders = new Set(roles.map((r) => r.gender_condition));
  const periods = roles.map((r) => r.min_work_period).filter((x) => x !== null);
  const ages = (k: "age_min" | "age_max") => roles.map((r) => r[k]).filter((x) => x !== null);
  return {
    ...first,
    tagline: roles.map((r) => r.tagline.trim()).join(" · "),
    recruit_count: roles.reduce((n, r) => n + (r.recruit_count ?? 0), 0) || null,
    gender_condition: genders.size === 1 ? first.gender_condition : "any",
    age_min: ages("age_min").length ? Math.min(...ages("age_min")) : null,
    age_max: ages("age_max").length ? Math.max(...ages("age_max")) : null,
    min_work_period: periods.length ? PERIOD_ORDER.find((o) => periods.includes(o)) ?? null : null,
    schedule_flexible: roles.some((r) => r.schedule_flexible),
    work_tasks: [...new Set(roles.flatMap((r) => r.work_tasks))],
    work_content: roles.map((r) => r.work_content.trim()).filter(Boolean).join(", "),
    has_stipend: roles.some((r) => r.has_stipend),
    stipend_description: roles
      .filter((r) => r.has_stipend && r.stipend_description.trim())
      .map((r) => `${r.tagline}: ${r.stipend_description.trim()}`)
      .join(" / "),
    party_required: roles.some((r) => r.party_required) ? true : null,
  };
}

export function missingRequiredWithRoles(common: PostFields, roles: RoleFields[]) {
  if (roles.length < 2) return missingRequired(common);
  const out = missingRequired({ ...common, ...summarizeRoles(roles), tagline: common.tagline }).filter(
    (m) => !(ROLE_KEYS as readonly string[]).includes(m.field) || m.field === "tagline",
  );
  roles.forEach((r, i) => {
    const name = r.tagline.trim() || `자리 ${i + 1}`;
    for (const m of missingRequired({ ...common, ...r })) {
      if ((ROLE_KEYS as readonly string[]).includes(m.field)) {
        out.push({ field: m.field, label: `${name} ${m.field === "tagline" ? "이름" : m.label}` });
      }
    }
  });
  return out;
}

// 저장된 표준 양식 공고 → 확인 화면 값 (수정용). 표준 칸이 없는 예전 공고는 null.
// 입도일 ASAP 표시값(9999-12-31 등)은 화면이 그대로 "바로 입도"로 다룬다.
export function fromJobPost(job: import("@/types/database").JobPost): { post: PostFields; roles: RoleFields[] } | null {
  if (!job.schedule_type) return null;
  const periodKey = (Object.keys(MIN_PERIODS) as (keyof typeof MIN_PERIODS)[]).find((k) => MIN_PERIODS[k] === job.min_work_period) ?? null;
  const taskLabels = new Set<string>(Object.values(WORK_TASKS));
  const raw = {
    ...EMPTY_POST,
    tagline: job.tagline ?? job.title,
    recruit_count: job.recruit_count,
    gender_condition: job.gender_condition,
    age_min: job.age_min ?? null,
    age_max: job.age_max ?? null,
    is_urgent: job.is_urgent,
    work_start_date: job.work_start_date,
    min_work_period: periodKey,
    schedule_type: job.schedule_type,
    work_days: job.schedule_type === "cycle" ? job.work_days_per_week : null,
    off_days: job.schedule_type === "cycle" ? job.off_days_per_week : null,
    monthly_work_days: job.monthly_work_days ?? null,
    schedule_flexible: Boolean(job.schedule_flexible),
    work_shifts: job.work_shifts ?? [],
    daily_hours: job.daily_hours ?? "",
    work_tasks: job.work_tasks ?? [],
    // 기존 칸 work_content 는 "업무 라벨, 직접 쓴 내용"이 합쳐져 있다. 라벨만 빼고 되돌린다.
    work_content: (job.work_content ?? "").split(", ").filter((x) => !taskLabels.has(x)).join(", "),
    room_type: job.room_type ?? null,
    room_gender_separated: job.room_gender_separated ?? null,
    provides_meal: job.provides_meal,
    meal_types: job.meal_types ?? [],
    has_stipend: job.stipend_type !== "none",
    stipend_description: job.stipend_description ?? "",
    party_kind: job.party_kind ?? null,
    party_required: job.party_required ?? null,
    perks: job.perks ?? [],
    intro_vibe: job.intro_vibe ?? "",
    intro_daily: job.intro_daily ?? "",
    preferred_conditions: job.preferred_conditions ?? "",
    caution: job.caution ?? "",
  };
  const parsed = PostFieldsSchema.safeParse(raw);
  if (!parsed.success) return null;
  const roles = RoleFieldsSchema.array().safeParse(job.roles ?? []);
  const roleList = roles.success && roles.data.length > 1 ? roles.data : [];
  // 자리 여럿이면 공통 칸의 한 줄 소개가 곧 모집글 제목. 업무 내용은 자리 카드에 있다.
  return { post: roleList.length ? { ...parsed.data, work_content: "" } : parsed.data, roles: roleList };
}
