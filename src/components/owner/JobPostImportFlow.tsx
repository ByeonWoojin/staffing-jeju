"use client";

// 모집글 등록: ① 원래 쓰던 글 넣기 → ② 확인·수정 → ③ 미리보기 → 게시.
// 게하 하나에 모집글은 1개. 자리가 여럿이면 한 모집글 안에 자리 카드로 묶는다.
// 레퍼런스: 알바천국 AI 공고(결과를 기존 양식 칸에 바로 채움), 문서 추출 사람 검토(불확실한 칸만 표시).
import { Children, createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  importJobPost,
  type ImportResponse,
  publishStandardJobPost,
} from "@/app/onboarding/owner/job-post/import-actions";
import { ASAP_WORK_START_DATE, getTodayDateStringInKorea } from "@/lib/job-post-date-validation";
import { compressImage } from "@/lib/compress-image";
import { trackEvent } from "@/lib/analytics/client";
import { ANALYTICS_EVENTS } from "@/lib/analytics/events";
import {
  EMPTY_POST,
  GENDERS,
  MEAL_TYPES,
  MIN_PERIODS,
  PARTY_KINDS,
  PERKS,
  ROLE_KEYS,
  ROOM_TYPES,
  WORK_TASKS,
  missingRequired,
  pickRole,
  scheduleText,
  shiftsText,
  startDateOk,
  type FieldKey,
  type ImportedPost,
  type PostFields,
  type RoleFields,
} from "@/lib/job-import/standard";
import { Badge, Button, Card, Input, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";

type Stage = "input" | "loading" | "review" | "preview";
type Mode = "all" | "common" | "role";
type Uncertain = ImportedPost["uncertain"][number];

const REQUIRED = new Set<FieldKey>([
  "tagline", "recruit_count", "gender_condition", "work_start_date", "min_work_period",
  "schedule_type", "work_days", "off_days", "monthly_work_days",
  "work_tasks", "provides_meal", "party_kind",
]);
const isRoleKey = (k: FieldKey) => (ROLE_KEYS as readonly string[]).includes(k);

// 확인 화면은 한 화면에 한 묶음씩. 칸 → 묶음, 묶음 → 단계.
type Section = "roles" | "basic" | "when" | "work" | "offer" | "intro";
const SECTION_OF: Partial<Record<FieldKey, Section>> = {
  work_start_date: "when", min_work_period: "when",
  schedule_type: "work", work_days: "work", off_days: "work", monthly_work_days: "work",
  work_shifts: "work", daily_hours: "work", work_tasks: "work", work_content: "work",
  room_type: "offer", provides_meal: "offer", has_stipend: "offer", party_kind: "offer", perks: "offer",
};
const sectionOf = (k: FieldKey): Section => SECTION_OF[k] ?? "basic";
const STEPS_SINGLE: { title: string; sections: Section[] }[] = [
  { title: "누구를, 언제 뽑나요?", sections: ["basic", "when"] },
  { title: "어떻게 일하나요?", sections: ["work"] },
  { title: "무엇을 제공하나요?", sections: ["offer"] },
  { title: "소개 글을 확인해 주세요", sections: ["intro"] },
];
const STEPS_MULTI: { title: string; sections: Section[] }[] = [
  { title: "모집하는 자리를 확인해 주세요", sections: ["roles"] },
  { title: "모든 자리에 같은 조건이에요", sections: ["basic", "when"] },
  { title: "무엇을 제공하나요?", sections: ["offer"] },
  { title: "소개 글을 확인해 주세요", sections: ["intro"] },
];
const SectionsContext = createContext<Section[] | null>(null);

type Props = {
  guesthouse: { name: string; region: string };
  initialRemaining: number;
  redirectPath?: string | null;
  // 모집글 수정: 저장된 값으로 확인 화면부터 시작하고, 게시 대신 그 글을 고친다.
  // post 가 없으면 예전 양식 글이다. 붙여넣기부터 받아 새 양식으로 같은 글을 덮어쓴다 (지원자·사진 유지).
  edit?: { jobPostId: string; post?: PostFields; roles?: RoleFields[] };
  // 인스타 세션이 끊겨 링크 불러오기가 안 될 때 입력 화면에 안내를 띄운다.
  instagramDown?: boolean;
};

export function JobPostImportFlow({ guesthouse, initialRemaining, redirectPath, edit, instagramDown }: Props) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>(edit?.post ? "review" : "input");
  const [input, setInput] = useState("");
  const [remaining, setRemaining] = useState(initialRemaining);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ reason: string; message: string } | null>(null);
  const [post, setPost] = useState<PostFields>(edit?.post ?? EMPTY_POST);
  const [uncertain, setUncertain] = useState<Uncertain[]>([]);
  // 자리가 2개 이상일 때만 채운다. 비어 있으면 post 하나가 곧 자리 하나.
  const [roles, setRoles] = useState<RoleFields[]>(edit?.roles ?? []);
  const [roleUncertain, setRoleUncertain] = useState<Uncertain[][]>((edit?.roles ?? []).map(() => []));
  const [publishing, setPublishing] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  // 빈칸 있는 자리 카드만 처음에 펼친다. 그 뒤로는 사장님이 연다 (채우는 순간 접히지 않게).
  const [openRoles, setOpenRoles] = useState<boolean[]>([]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [stage, step]);

  const startReview = (imported: ImportedPost[], postTagline = "") => {
    // 인원이 원문에 없으면 1명으로 둔다. 사장님이 대부분 1명을 뽑고, 스테퍼로 바로 바꿀 수 있다.
    const posts = imported.map((x) => ({
      fields: { ...x.fields, recruit_count: x.fields.recruit_count ?? 1 },
      uncertain: x.uncertain.filter((u) => u.field !== "recruit_count" || x.fields.recruit_count !== null),
    }));
    const multi = posts.length > 1;
    setPost(posts[0] ? { ...posts[0].fields, ...(multi ? { tagline: postTagline } : {}) } : { ...EMPTY_POST, recruit_count: 1 });
    setUncertain((posts[0]?.uncertain ?? []).filter((u) => !multi || !isRoleKey(u.field)));
    setRoles(multi ? posts.map((x) => pickRole(x.fields)) : []);
    setRoleUncertain(multi ? posts.map((x) => x.uncertain.filter((u) => isRoleKey(u.field))) : []);
    // 빈칸이나 여쭤볼 칸이 있는 자리만 펼쳐 둔다
    setOpenRoles(multi ? posts.map((x) =>
      missingRequired(x.fields).some((m) => isRoleKey(m.field)) || x.uncertain.some((u) => u.status === "ask" && isRoleKey(u.field))) : []);
    setMessage(null);
    setStep(0);
    setStage("review");
  };

  const runImport = async () => {
    setStage("loading");
    setFailure(null);
    const res = await importJobPost(input).catch((): ImportResponse => ({ ok: false, reason: "error", message: "" }));
    if (res.remaining !== undefined) setRemaining(res.remaining);
    if (!res.ok) {
      setFailure(res);
      // 실패한 입력을 GA 에서 보고 고칠 수 있게 남긴다. 연락처는 가린다 (GA 값은 100자까지).
      trackEvent(ANALYTICS_EVENTS.JOB_IMPORT_FAIL, { reason: res.reason, ...describeInput(input) });
      setStage("input");
      // 제목 아래 안내가 보이게 맨 위로 (입력칸에 포커스가 남아 있으면 브라우저가 그 자리에 둔다)
      requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
      return;
    }
    setPhotos(res.images.map((src) => ({ src })));
    setPicked(res.images.slice(0, 5));
    startReview(res.result.posts, res.result.post_tagline);
  };

  const update = <K extends FieldKey>(key: K, value: PostFields[K]) => {
    setPost((prev) => ({ ...prev, [key]: value }));
    // 사장님이 손댄 칸은 확인한 것으로 본다.
    setUncertain((prev) => prev.filter((u) => u.field !== key));
  };
  const updateRole = (i: number) => <K extends FieldKey>(key: K, value: PostFields[K]) => {
    setRoles((prev) => prev.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
    setRoleUncertain((prev) => prev.map((us, j) => (j === i ? us.filter((u) => u.field !== key) : us)));
  };
  const removeRole = (i: number) => {
    const rest = roles.filter((_, j) => j !== i);
    if (rest.length === 1) {
      // 하나만 남으면 일반 모집글로 합친다.
      setPost((prev) => ({ ...prev, ...rest[0], tagline: prev.tagline }));
      setUncertain((prev) => [...prev, ...roleUncertain.filter((_, j) => j !== i)[0].filter((u) => u.field !== "tagline")]);
      setRoles([]);
      setRoleUncertain([]);
    } else {
      setRoles(rest);
      setOpenRoles((prev) => prev.filter((_, j) => j !== i));
      setRoleUncertain((prev) => prev.filter((_, j) => j !== i));
    }
  };

  const publish = async () => {
    setPublishing(true);
    setMessage(null);
    try {
      const res = await publishStandardJobPost(post, roles, redirectPath, edit?.jobPostId,
        picked.map((src) => photos.find((x) => x.src === src)?.file ?? src));
      if (!res.ok) {
        setMessage(res.message);
        setStage("review");
        return;
      }
      router.push(res.redirectTo);
      router.refresh();
    } catch {
      setMessage("게시하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setPublishing(false);
    }
  };

  const multi = roles.length > 1;
  const steps = multi ? STEPS_MULTI : STEPS_SINGLE;
  const current = steps[Math.min(step, steps.length - 1)];
  const missingIn = (sections: Section[]) =>
    multi
      ? [
          ...(sections.includes("roles")
            ? roles.flatMap((r, i) => missingRequired({ ...post, ...r })
                .filter((m) => isRoleKey(m.field))
                .map((m) => ({ ...m, label: `${r.tagline || `자리 ${i + 1}`} ${m.field === "tagline" ? "이름" : m.label}` })))
            : []),
          ...missingRequired(post).filter((m) => (!isRoleKey(m.field) || m.field === "tagline") && sections.includes(sectionOf(m.field))),
        ]
      : missingRequired(post).filter((m) => sections.includes(sectionOf(m.field)));
  const missing = missingIn(current.sections);
  const isLast = step >= steps.length - 1;
  // 원문이 두 가지로 읽힌 칸(ask)은 어디든 질문으로, 원문에 없던 필수 칸(missing)만 안내. 규칙대로 바꾼 칸(inferred)은 조용히.
  const flagFrom = (list: Uncertain[]) => (key: FieldKey) => {
    const u = list.find((x) => x.field === key && x.status !== "inferred");
    return u && (u.status === "ask" || REQUIRED.has(key)) ? u : undefined;
  };
  const flag = flagFrom(uncertain);
  const askCount = [uncertain, ...roleUncertain].flat().filter((u) => u.status === "ask").length;

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-8 pb-32">
      {stage === "input" || stage === "loading" ? (
        <>
          <header className="flex flex-col gap-1.5">
            <h1 className="break-keep text-h2 text-neutral-900">{edit ? "모집글 수정" : "모집글 올리기"}</h1>
            <p className="break-keep text-body-sm text-neutral-500">
              {edit
                ? "모집글 양식이 바뀌었어요. 원래 글을 붙여넣으면 새 양식으로 옮겨 드려요. 지원자와 사진은 그대로 남아요."
                : "다른 곳에 올렸던 모집글을 붙여넣으면 스탭핑 양식으로 정리해 드려요."}
            </p>
          </header>
          {instagramDown && (
            // 디자인 원본: Figma STAFFING 236:88. 글자가 이미지라 alt 에 같은 문구를 넣는다.
            <Image
              role="status"
              src="/images/banners/instagram-link-paused.webp"
              alt="잠시 안내. 인스타 링크 불러오기가 잠시 쉬고 있어요. 글을 복사해서 붙여넣어 주세요."
              width={1080}
              height={360}
              priority
              className="h-auto w-full rounded-md"
            />
          )}
          {/* 실패하면 화면이 맨 위로 가므로 안내도 제목 바로 아래에 둔다 */}
          {failure && (failure.reason === "error" ? <ReadFailed /> : (
            <p role="status" className="break-keep rounded-md border border-danger-light bg-neutral-0 px-4 py-3 text-body-sm font-semibold text-danger-muted">{failure.message}</p>
          ))}
          <Card padding="lg" className="flex flex-col gap-5">
            <ImportHint instagramDown={Boolean(instagramDown)} />
            <div className="flex flex-col gap-2">
              <label htmlFor="import-input" className="text-body-sm font-semibold text-neutral-800">원래 모집글</label>
              <Textarea
                id="import-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={"링크나 글 내용을 붙여넣어 주세요\n\n예) [애월 ○○게하] 스탭 구해요!\n3일 근무 2일 휴무 · 숙식 제공"}
                rows={7}
                disabled={stage === "loading"}
              />
              <p className="text-caption text-neutral-500">
                오늘 남은 불러오기 {remaining}/5회 · 연락처와 링크는 자동으로 지워요
              </p>
            </div>
            {stage === "loading" && (
              <p role="status" className="rounded-md bg-neutral-50 px-4 py-3 text-body-sm text-neutral-700">
                글을 읽고 정리하는 중이에요. 10초쯤 걸려요.
              </p>
            )}
          </Card>
          <TextLink onClick={() => startReview([])}>원래 글이 없으면 직접 쓸 수 있어요</TextLink>
          <BottomBar>
            <Button
              type="button" size="lg" fullWidth
              disabled={!input.trim() || remaining <= 0 || stage === "loading"}
              onClick={runImport}
            >
              {stage === "loading" ? "불러오는 중..." : "불러오기"}
            </Button>
          </BottomBar>
        </>
      ) : stage === "review" ? (
        <>
          <div className="flex flex-col gap-3">
            <div className="flex gap-1.5" aria-label={`${steps.length}단계 중 ${step + 1}단계`}>
              {steps.map((_, i) => (
                <span key={i} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary-500" : "bg-neutral-200")} />
              ))}
            </div>
            <Heading
              title={current.title}
              sub={step === 0
                ? [
                    edit ? "" : multi ? `자리 ${roles.length}개를 모집글 하나로 묶었어요.` : "원래 글에서 옮겨왔어요.",
                    askCount ? `원문만으로는 알 수 없는 ${askCount}곳을 여쭤볼게요.` : "",
                  ].filter(Boolean).join(" ")
                : current.sections.includes("intro") ? "안 써도 괜찮아요. 쓰면 스탭이 게하 분위기를 미리 알 수 있어요." : ""}
            />
          </div>
          {current.sections.includes("roles") && (
              <section className="flex flex-col gap-4">
                {roles.map((r, i) => {
                  const rp = { ...post, ...r };
                  const left = missingRequired(rp).filter((m) => isRoleKey(m.field)).length;
                  const asks = (roleUncertain[i] ?? []).filter((u) => u.status === "ask").length;
                  return (
                    <details key={i} open={openRoles[i] ?? false}
                      onToggle={(e) => { const o = e.currentTarget.open; setOpenRoles((prev) => prev.map((v, j) => (j === i ? o : v))); }}
                      className="group/card rounded-2xl border border-neutral-200 bg-neutral-0 p-4">
                      <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
                        <span className="flex flex-col gap-1">
                          <span className="text-body font-bold text-neutral-800">{r.tagline || `자리 ${i + 1}`}</span>
                          <span className="text-body-sm text-neutral-500">
                            {[`${rp.recruit_count ?? "-"}명`, GENDERS[rp.gender_condition], scheduleText(rp), shiftsText(rp)].filter(Boolean).join(" · ")}
                          </span>
                          {(left > 0 || asks > 0) && (
                            <span className="text-body-sm font-semibold text-primary-600">
                              {[left > 0 && `${left}칸 비었어요`, asks > 0 && `${asks}곳 확인해 주세요`].filter(Boolean).join(" · ")}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-body-sm text-neutral-500 group-open/card:hidden">고치기</span>
                        <span className="hidden shrink-0 text-body-sm text-neutral-500 group-open/card:inline">접기</span>
                      </summary>
                      <div className="mt-6 flex flex-col gap-6">
                        <ReviewForm post={rp} update={updateRole(i)} flag={flagFrom(roleUncertain[i] ?? [])} mode="role" />
                        <button type="button" className="self-start text-body-sm text-neutral-500 underline underline-offset-4"
                          onClick={() => removeRole(i)}>이 자리 빼기</button>
                      </div>
                    </details>
                  );
                })}
              </section>
          )}
          <SectionsContext.Provider value={current.sections}>
            <ReviewForm post={post} update={update} flag={flag} mode={multi ? "common" : "all"} />
          </SectionsContext.Provider>
          {isLast && !edit && (
            <PhotoPicker photos={photos} picked={picked} onChange={setPicked}
              onAdd={(added) => { setPhotos((prev) => [...prev, ...added]); setPicked((prev) => [...prev, ...added.map((x) => x.src)].slice(0, 5)); }} />
          )}
          {message && <p role="status" className="text-body-sm font-semibold text-danger-muted">{message}</p>}
          <BottomBar>
            {missing.length > 0 && (
              <p className="text-body-sm text-neutral-500">
                <b className="text-neutral-800">{missing.length}칸</b>만 더 채우면 돼요 · {missing.map((m) => m.label).join(", ")}
              </p>
            )}
            <div className="flex gap-2">
              {step > 0 && (
                <Button type="button" size="lg" variant="outline" className="shrink-0 whitespace-nowrap px-6" onClick={() => setStep(step - 1)}>이전</Button>
              )}
              <Button
                type="button" size="lg" fullWidth disabled={missing.length > 0}
                onClick={() => (isLast ? setStage("preview") : setStep(step + 1))}
              >
                {isLast ? "스탭에게 보이는 화면 보기" : "다음"}
              </Button>
            </div>
          </BottomBar>
        </>
      ) : (
        <>
          <Heading title="스탭에게는 이렇게 보여요" sub={edit ? "저장하면 바로 바뀌어요." : "게시한 뒤에도 언제든 고칠 수 있어요."} />
          <Preview post={post} roles={roles} guesthouse={guesthouse} photos={picked} />
          {message && <p role="status" className="text-body-sm font-semibold text-danger-muted">{message}</p>}
          <TextLink onClick={() => setStage("review")}>← 내용 고치기</TextLink>
          <BottomBar>
            <Button type="button" size="lg" fullWidth disabled={publishing} onClick={publish}>
              {publishing ? "저장하는 중..." : edit ? "저장하기" : "게시하기"}
            </Button>
          </BottomBar>
        </>
      )}
    </div>
  );
}

// ── 확인 폼 ───────────────────────────────────────────────

function ReviewForm({
  post: p, update, flag, mode = "all",
}: {
  post: PostFields;
  update: <K extends FieldKey>(key: K, value: PostFields[K]) => void;
  flag: (key: FieldKey) => Uncertain | undefined;
  mode?: Mode;
}) {
  const asap = p.work_start_date === ASAP_WORK_START_DATE;
  const today = getTodayDateStringInKorea();
  const yearLater = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  // common: 모집글 공통 칸만, role: 자리마다 다른 칸만, all: 전부(자리 하나).
  // tagline 은 양쪽 다: 공통에선 모집글 한 줄 소개, 자리에선 자리 이름.
  const show = (k: FieldKey) => mode === "all" || k === "tagline" || (mode === "role") === isRoleKey(k);
  return (
    <div className="flex flex-col gap-8">
      <Group id="basic" title={mode === "common" ? "모집글" : "기본"}>
        {show("tagline") && (
        <Field label={mode === "role" ? "자리 이름" : "한 줄 소개"} flag={flag("tagline")}>
          <Input aria-label={mode === "role" ? "자리 이름" : "한 줄 소개"} value={p.tagline} maxLength={40}
            onChange={(e) => update("tagline", e.target.value)} placeholder={mode === "role" ? "예: 파티 스탭" : "예: 바다 앞 조용한 독채 게하"} />
        </Field>
        )}
        {show("recruit_count") && (
        <Field label="모집 인원" flag={flag("recruit_count")}>
          <Stepper label="모집 인원" unit="명" min={1} value={p.recruit_count} onChange={(v) => update("recruit_count", v)} />
        </Field>
        )}
        {show("gender_condition") && (
        <Field label="성별" flag={flag("gender_condition")}>
          <Chips options={GENDERS} value={p.gender_condition} onChange={(v) => update("gender_condition", v)} />
        </Field>
        )}
        {show("age_min") && (
        <Optional label="나이 조건" has={p.age_min !== null || p.age_max !== null} flag={flag("age_min") ?? flag("age_max")}>
          <div className="flex items-center gap-2">
            <Input aria-label="최소 나이" type="number" inputMode="numeric" value={p.age_min ?? ""} placeholder="최소"
              onChange={(e) => update("age_min", e.target.value ? Number(e.target.value) : null)} />
            <span className="text-neutral-400">~</span>
            <Input aria-label="최대 나이" type="number" inputMode="numeric" value={p.age_max ?? ""} placeholder="최대"
              onChange={(e) => update("age_max", e.target.value ? Number(e.target.value) : null)} />
          </div>
        </Optional>
        )}
        {show("is_urgent") && <Toggle label="급구" checked={p.is_urgent} onChange={(v) => update("is_urgent", v)} />}
      </Group>

      <Group id="when" title="언제">
        {show("work_start_date") && (
        <Field label="입도일" flag={flag("work_start_date")}>
          <div className="flex flex-col gap-2">
            <Chips
              options={{ asap: "바로 입도", date: "날짜 정하기" }}
              value={p.work_start_date === null ? null : asap ? "asap" : "date"}
              onChange={(v) => update("work_start_date", v === "asap" ? ASAP_WORK_START_DATE : "")}
            />
            {p.work_start_date !== null && !asap && (
              <Input aria-label="입도일" type="date" value={p.work_start_date} min={today} max={yearLater}
                error={p.work_start_date && !startDateOk(p.work_start_date) ? "오늘부터 1년 안의 날짜로 골라 주세요." : undefined}
                onChange={(e) => update("work_start_date", e.target.value || "")} />
            )}
            {/* 022 마이그레이션: 올리거나 끌어올린 뒤 30일 동안 활동이 없으면 자동 마감. 날짜가 지난 글도 바로 입도로 바뀌어 같은 규칙을 따른다. */}
            {asap && (
              <p className="text-[13px] text-neutral-500">바로 입도로 올린 글은 30일 동안 끌어올리지 않으면 자동으로 마감돼요.</p>
            )}
          </div>
        </Field>
        )}
        {show("min_work_period") && (
        <Field label="최소 기간" flag={flag("min_work_period")}>
          <Chips options={MIN_PERIODS} value={p.min_work_period} onChange={(v) => update("min_work_period", v)} />
        </Field>
        )}
      </Group>

      <Group id="work" title="근무">
        {show("schedule_type") && (
        <Field label="근무 패턴" flag={(p.schedule_type === "monthly" ? flag("monthly_work_days") : flag("work_days") ?? flag("off_days")) ?? flag("schedule_type")}>
          <div className="flex flex-col gap-3">
            <Segmented options={{ cycle: "며칠 일하고 며칠 쉬기", monthly: "한 달에 며칠" }}
              value={p.schedule_type ?? "cycle"} onChange={(v) => update("schedule_type", v)} />
            {p.schedule_type === "monthly" ? (
              <Stepper label="한 달 근무일" unit="일 근무" min={1} max={31} value={p.monthly_work_days}
                onChange={(v) => update("monthly_work_days", v)} />
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Stepper label="근무일" unit="일 근무" min={1} max={14} value={p.work_days}
                  onChange={(v) => { update("work_days", v); if (!p.schedule_type) update("schedule_type", "cycle"); }} />
                <Stepper label="휴무일" unit="일 휴무" min={0} max={14} value={p.off_days}
                  onChange={(v) => { update("off_days", v); if (!p.schedule_type) update("schedule_type", "cycle"); }} />
              </div>
            )}
            <Toggle label="스케줄 조율 가능" checked={p.schedule_flexible} onChange={(v) => update("schedule_flexible", v)} />
          </div>
        </Field>
        )}
        {show("work_shifts") && (
        <Optional label="하루 근무 시간" has={Boolean(p.daily_hours) || p.work_shifts.length > 0} flag={flag("daily_hours") ?? flag("work_shifts")}>
          <div className="flex flex-col gap-2">
            {p.work_shifts.length === 0 && (
              <Input aria-label="하루 근무 시간" value={p.daily_hours} placeholder="예: 3~4시간"
                onChange={(e) => update("daily_hours", e.target.value)} />
            )}
            {p.work_shifts.map((s, i) => (
                            // 폰에서는 시간대 이름을 윗줄로 올려 시각 칸이 잘리지 않게 한다
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-1.5 sm:grid-cols-[4rem_minmax(0,1fr)_auto_minmax(0,1fr)_auto]">
                <div className="col-span-4 w-24 sm:col-span-1 sm:w-auto">
                  <Input aria-label="시간대 이름" value={s.label} placeholder="오전" className="px-2"
                    onChange={(e) => update("work_shifts", p.work_shifts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                </div>
                <Input aria-label="시작" type="time" value={s.start} className="px-2"
                  onChange={(e) => update("work_shifts", p.work_shifts.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
                <span className="text-neutral-400">~</span>
                <Input aria-label="끝" type="time" value={s.end ?? ""} className="px-2"
                  onChange={(e) => update("work_shifts", p.work_shifts.map((x, j) => (j === i ? { ...x, end: e.target.value || null } : x)))} />
                <button type="button" aria-label="시간대 삭제" className="px-1 text-neutral-400"
                  onClick={() => update("work_shifts", p.work_shifts.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            {p.work_shifts.length < 3 && (
              <button type="button" className="self-start text-body-sm text-neutral-500 underline underline-offset-4"
                onClick={() => update("work_shifts", [...p.work_shifts, { label: "", start: "", end: null }])}>
                {p.work_shifts.length === 0 ? "시작·끝 시각이 정해져 있어요 (선택)" : "+ 시간대 추가"}
              </button>
            )}
          </div>
        </Optional>
        )}
        {show("work_tasks") && (
        <Field label="업무" flag={flag("work_tasks")}>
          <MultiChips options={WORK_TASKS} value={p.work_tasks} onChange={(v) => update("work_tasks", v)} />
        </Field>
        )}
        {show("work_content") && (
        <Optional label="기타 업무" has={Boolean(p.work_content)}>
          <Input aria-label="기타 업무" value={p.work_content} placeholder="예: 강아지 산책"
            onChange={(e) => update("work_content", e.target.value)} />
        </Optional>
        )}
      </Group>

      <Group id="offer" title="제공">
        {show("room_type") && (
        <Optional label="숙소" has={p.room_type !== null || p.room_gender_separated !== null} flag={flag("room_type") ?? flag("room_gender_separated")}>
          <Chips options={ROOM_TYPES} value={p.room_type} onChange={(v) => update("room_type", v)} />
          <Toggle label="남녀 분리" checked={Boolean(p.room_gender_separated)} onChange={(v) => update("room_gender_separated", v)} />
        </Optional>
        )}
        {show("provides_meal") && (
        <Field label="식사" flag={flag("provides_meal")}>
          <Chips options={{ yes: "제공", no: "없음" }} value={p.provides_meal === null ? null : p.provides_meal ? "yes" : "no"}
            onChange={(v) => update("provides_meal", v === "yes")} />
          {p.provides_meal && (
            <div className="mt-2"><MultiChips options={MEAL_TYPES} value={p.meal_types} onChange={(v) => update("meal_types", v)} /></div>
          )}
        </Field>
        )}
        {show("has_stipend") && (
        <Field label="급여·보상" flag={flag("has_stipend")}>
          {/* 게하 스탭은 대개 무급이라 없음이 기본. 있을 때만 체크한다. */}
          <Toggle label="급여·보상이 있어요" checked={Boolean(p.has_stipend)} onChange={(v) => update("has_stipend", v)} />
          {p.has_stipend && (
            <Input aria-label="보상 내용" className="mt-2" value={p.stipend_description} placeholder="예: 월 30만원, 만근 시 항공권"
              onChange={(e) => update("stipend_description", e.target.value)} />
          )}
        </Field>
        )}
        {(show("party_kind") || (p.party_kind && p.party_kind !== "none")) && (
        <Field label={show("party_kind") ? "파티" : "파티 참여"} flag={flag("party_kind") ?? flag("party_required")}>
          {show("party_kind") && <Chips options={PARTY_KINDS} value={p.party_kind} onChange={(v) => update("party_kind", v)} />}
          {show("party_required") && p.party_kind && p.party_kind !== "none" && (
            <div className="mt-2">
              <Chips options={{ yes: "스탭 참여 필수", no: "참여 자유" }}
                value={p.party_required === null ? null : p.party_required ? "yes" : "no"}
                onChange={(v) => update("party_required", v === "yes")} />
            </div>
          )}
        </Field>
        )}
        {show("perks") && (
        <Optional label="복지" has={p.perks.length > 0}>
          <MultiChips options={PERKS} value={p.perks} onChange={(v) => update("perks", v)} />
        </Optional>
        )}
      </Group>

      {mode !== "role" && (
      <Group id="intro" title="소개 글 (선택)">
        {([
          ["intro_vibe", "분위기·위치", "어떤 게하인지, 근처에 뭐가 있는지", 4],
          ["intro_daily", "하루 일과", "스탭의 하루가 어떻게 흘러가는지", 4],
          ["preferred_conditions", "이런 분을 찾아요", "", 3],
          ["caution", "지원 전 알아두세요", "", 3],
        ] as const).map(([key, label, placeholder, rows]) => (
          <Optional key={key} label={label} has={Boolean(p[key])}>
            <Textarea aria-label={label} value={p[key]} rows={rows} placeholder={placeholder}
              onChange={(e) => update(key, e.target.value)} />
          </Optional>
        ))}
      </Group>
      )}
    </div>
  );
}

// ── 미리보기 (스탭 화면 요약) ──────────────────────────────

const roleRows = (p: PostFields): [string, string][] => [
  ["모집", `${p.recruit_count ?? "-"}명 · ${GENDERS[p.gender_condition]}${p.age_min || p.age_max ? ` · ${p.age_min ?? ""}~${p.age_max ?? ""}세` : ""}`],
  ["최소 기간", p.min_work_period ? MIN_PERIODS[p.min_work_period] : ""],
  ["근무", [scheduleText(p), p.schedule_flexible ? "조율 가능" : ""].filter(Boolean).join(" · ")],
  ["시간", shiftsText(p)],
  ["업무", [...p.work_tasks.map((t) => WORK_TASKS[t]), p.work_content].filter(Boolean).join(", ")],
  ["보상", p.has_stipend ? (p.stipend_description || "있음") : "없음"],
];
const commonRows = (p: PostFields, partyRequired: boolean): [string, string][] => [
  ["입도일", p.work_start_date === ASAP_WORK_START_DATE ? "바로 입도" : (p.work_start_date ?? "")],
  ["숙소", [p.room_type ? ROOM_TYPES[p.room_type] : "제공", p.room_gender_separated ? "남녀 분리" : ""].filter(Boolean).join(" · ")],
  ["식사", p.provides_meal ? (p.meal_types.map((m) => MEAL_TYPES[m]).join(", ") || "제공") : "없음"],
  ["파티", p.party_kind ? PARTY_KINDS[p.party_kind] + (p.party_kind !== "none" && partyRequired ? " · 참여 필수" : "") : ""],
  ["복지", p.perks.map((x) => PERKS[x]).join(", ")],
];

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-2 text-body-sm">
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-neutral-500">{k}</dt>
          <dd className="text-neutral-800">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Preview({ post: p, roles, guesthouse, photos }: { post: PostFields; roles: RoleFields[]; guesthouse: { name: string; region: string }; photos: string[] }) {
  const multi = roles.length > 1;
  return (
    <article className="flex flex-col gap-5 rounded-2xl border border-neutral-100 bg-neutral-0 p-5">
      {photos.length > 0 && (
        <div className="-mx-5 -mt-5 flex snap-x gap-1 overflow-x-auto rounded-t-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element -- 원문 서버의 사진을 게시 전에 그대로 보여 준다 */}
          {photos.map((src) => <img key={src} src={src} alt="" referrerPolicy="no-referrer" className="aspect-[4/3] w-full shrink-0 snap-start object-cover" />)}
        </div>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-body-sm font-semibold text-primary-600">{guesthouse.region} · {guesthouse.name}{p.is_urgent ? " · 급구" : ""}</p>
        <h2 className="text-h3 text-neutral-800">{p.tagline}</h2>
      </div>
      {multi ? (
        <>
          <Rows rows={commonRows(p, false)} />
          <section className="flex flex-col gap-3 border-t border-neutral-100 pt-4">
            <h3 className="text-body-sm font-semibold text-neutral-800">모집하는 자리 {roles.length}개</h3>
            {roles.map((r, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-xl bg-neutral-50 p-4">
                <p className="text-body font-semibold text-neutral-800">{r.tagline}</p>
                <Rows rows={[...roleRows({ ...p, ...r }), ["파티", p.party_kind && p.party_kind !== "none" && r.party_required ? "참여 필수" : ""]]} />
              </div>
            ))}
          </section>
        </>
      ) : (
        <Rows rows={[...commonRows(p, Boolean(p.party_required)), ...roleRows(p)]} />
      )}
      {[["분위기·위치", p.intro_vibe], ["하루 일과", p.intro_daily], ["이런 분을 찾아요", p.preferred_conditions], ["지원 전 알아두세요", p.caution]]
        .filter(([, v]) => v.trim())
        .map(([k, v]) => (
          <section key={k} className="flex flex-col gap-1 border-t border-neutral-100 pt-4">
            <h3 className="text-body-sm font-semibold text-neutral-800">{k}</h3>
            <p className="whitespace-pre-line text-body-sm text-neutral-600">{v}</p>
          </section>
        ))}
    </article>
  );
}

// ── 작은 조각들 ───────────────────────────────────────────

function Heading({ title, sub }: { title: ReactNode; sub: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-h1 text-neutral-800">{title}</h1>
      <p className="text-body text-neutral-500">{sub}</p>
    </div>
  );
}

function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-neutral-100 bg-neutral-0 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-lg flex-col gap-2">{children}</div>
    </div>
  );
}

function TextLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="self-center text-body-sm text-neutral-500 underline underline-offset-4">
      {children}
    </button>
  );
}

function Group({ id, title, children }: { id: Section; title: string; children: ReactNode }) {
  // 단계 화면에서는 지금 단계의 묶음만. 자리 카드 안(Provider 밖)에서는 전부.
  const sections = useContext(SectionsContext);
  if (sections && !sections.includes(id)) return null;
  if (Children.toArray(children).length === 0) return null;
  return (
    <section className="flex flex-col gap-6 border-t border-neutral-100 pt-8 first:border-t-0 first:pt-0">
      {/* 단계에 묶음이 하나뿐이면 화면 제목이 곧 묶음 이름이라 숨긴다. */}
      {sections?.length !== 1 && <h2 className="text-title text-neutral-900">{title}</h2>}
      {children}
    </section>
  );
}

function Field({ label, flag, children }: { label: string; flag?: Uncertain; children: ReactNode }) {
  const ask = flag?.status === "ask";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-body-sm font-semibold text-neutral-800">{label}</span>
        {ask && <Badge variant="primary">확인해 주세요</Badge>}
      </div>
      {ask && (
        <p className="text-[13px] text-neutral-500">
          {flag.evidence ? <>원문의 <q className="text-neutral-700">{flag.evidence}</q> 부분이 헷갈려요. 맞게 골라 주세요.</> : "원문만으로는 알 수 없어요. 맞게 골라 주세요."}
        </p>
      )}
      {children}
      {flag?.status === "missing" && <p className="text-[13px] text-neutral-500">원문에 없어서 비워뒀어요.</p>}
    </div>
  );
}

function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button" aria-pressed={selected} onClick={onClick}
      className={cn(
        "rounded-full border px-4 py-2 text-body-sm",
        selected ? "border-primary-500 bg-primary-50 font-semibold text-primary-700" : "border-neutral-200 bg-neutral-0 text-neutral-700",
      )}
    >
      {children}
    </button>
  );
}

function Chips<T extends string>({ options, value, onChange }: { options: Record<T, string>; value: T | null; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {(Object.entries(options) as [T, string][]).map(([k, label]) => (
        <Chip key={k} selected={value === k} onClick={() => onChange(k)}>{label}</Chip>
      ))}
    </div>
  );
}

function MultiChips<T extends string>({ options, value, onChange }: { options: Record<T, string>; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {(Object.entries(options) as [T, string][]).map(([k, label]) => (
        <Chip key={k} selected={value.includes(k)}
          onClick={() => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k])}>
          {label}
        </Chip>
      ))}
    </div>
  );
}

function Stepper({ label, unit, value, min, max = 99, onChange }: {
  label: string; unit: string; value: number | null; min: number; max?: number; onChange: (v: number) => void;
}) {
  const btn = "flex size-10 items-center justify-center rounded-full border border-neutral-200 bg-neutral-0 text-h3 text-neutral-700 disabled:opacity-40";
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <button type="button" aria-label={`${label} 줄이기`} className={btn} disabled={value !== null && value <= min}
        onClick={() => onChange(Math.max(min, (value ?? min + 1) - 1))}>−</button>
      <span className="min-w-14 text-center text-body font-semibold text-neutral-800" aria-live="polite">
        {value ?? "-"}<span className="ml-0.5 text-body-sm font-normal text-neutral-500">{unit}</span>
      </span>
      <button type="button" aria-label={`${label} 늘리기`} className={btn} disabled={value !== null && value >= max}
        onClick={() => onChange(Math.min(max, (value ?? min - 1) + 1))}>+</button>
    </div>
  );
}

function Segmented<T extends string>({ options, value, onChange }: { options: Record<T, string>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="grid grid-cols-2 rounded-xl bg-neutral-100 p-1">
      {(Object.entries(options) as [T, string][]).map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={cn("rounded-lg py-2 text-body-sm", value === k ? "bg-neutral-0 font-semibold text-neutral-800 shadow-sm" : "text-neutral-500")}>
          {label}
        </button>
      ))}
    </div>
  );
}

// 선택 칸은 접어둔다. 값이 이미 있으면 펼친 채로.
// 선택 항목: 값이 없으면 "+ 추가" 한 줄로 접어 두고, 누르거나 값이 있으면 펼친다 (지워도 다시 접지 않는다).
function Optional({ label, has, flag, children }: { label: string; has: boolean; flag?: Uncertain; children: ReactNode }) {
  const [open, setOpen] = useState(has || Boolean(flag));
  if (open) return <Field label={label} flag={flag}>{children}</Field>;
  return (
    <button type="button" onClick={() => setOpen(true)}
      className="self-start text-body-sm font-semibold text-neutral-500 hover:text-neutral-700">
      + {label}
    </button>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-body-sm text-neutral-700">
      <input type="checkbox" className="size-4 accent-primary-500" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

// 사진: 원문 사진은 눌러서 넣고 빼고, 사장님 사진은 올리면 바로 들어간다. 고른 순서대로 올라간다 (최대 5장).
type Photo = { src: string; file?: File };
function PhotoPicker({ photos, picked, onAdd, onChange }: {
  photos: Photo[]; picked: string[]; onAdd: (p: Photo[]) => void; onChange: (v: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setAdding(true);
    const added = await Promise.all(
      [...files].filter((f) => f.type.startsWith("image/")).map(async (f) => {
        const file = await compressImage(f);
        return { src: URL.createObjectURL(file), file };
      }),
    );
    setAdding(false);
    onAdd(added);
  };
  return (
    <section className="flex flex-col gap-3 border-t border-neutral-100 pt-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-title text-neutral-900">사진</h2>
        <p className="text-[13px] text-neutral-500">
          {photos.some((p) => !p.file) ? "원래 글에 있던 사진이에요. 올릴 사진만 골라 주세요." : "게하 사진이 있으면 스탭이 더 많이 지원해요."} ({picked.length}/5)
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {photos.map(({ src }) => {
          const n = picked.indexOf(src);
          return (
            <button key={src} type="button" aria-pressed={n >= 0}
              disabled={n < 0 && picked.length >= 5}
              onClick={() => onChange(n >= 0 ? picked.filter((x) => x !== src) : [...picked, src])}
              className={cn("relative aspect-square overflow-hidden rounded-xl border-2 disabled:opacity-40",
                n >= 0 ? "border-primary-500" : "border-transparent")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- 원문 서버 사진·올린 파일을 게시 전에 그대로 보여 준다 */}
              <img src={src} alt="" referrerPolicy="no-referrer" className={cn("h-full w-full object-cover", n < 0 && "opacity-60")} />
              {n >= 0 && (
                <span className="absolute top-1.5 left-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary-500 text-caption font-bold text-white">
                  {n + 1}
                </span>
              )}
            </button>
          );
        })}
        {picked.length < 5 && (
          <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-neutral-300 bg-neutral-0 text-body-sm font-semibold text-neutral-500 hover:border-neutral-400">
            <span className="text-title">+</span>
            {adding ? "올리는 중..." : "사진 올리기"}
            <input type="file" accept="image/*" multiple className="sr-only" disabled={adding}
              onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
    </section>
  );
}

// 첫 화면 안내: 어떤 글을 넣으면 되는지, 넣으면 어떻게 바뀌는지 한눈에.
function ImportHint({ instagramDown }: { instagramDown: boolean }) {
  // 그림 원본: Figma STAFFING 240:2 (어지러운 글 → 정리된 양식).
  return (
    <div className="flex flex-col gap-3">
      <Image src="/images/job-import/how-it-works.webp" alt="" width={960} height={468} priority className="mx-auto h-auto w-full max-w-sm" />
      <p className="break-keep text-body-sm text-neutral-600">
        {instagramDown ? "네이버 카페 링크" : "인스타·네이버 카페 링크"}는 링크만, 블로그·당근·메모에 쓴 글은 내용을 복사해서 넣어 주세요.
        정리된 내용은 올리기 전에 한 번 더 확인할 수 있어요.
      </p>
    </div>
  );
}

// AI 쪽 오류로 못 읽었을 때. 사장님 잘못이 아니라는 걸 먼저 알린다. 그림 원본: Figma STAFFING 240:3.
function ReadFailed() {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md border border-neutral-100 bg-neutral-50 p-4">
      <Image src="/images/job-import/read-failed.webp" alt="" width={56} height={56} className="shrink-0" />
      <div className="flex flex-col gap-1">
        <p className="text-body-sm font-semibold text-neutral-900">죄송해요, 글을 읽다가 문제가 생겼어요</p>
        <p className="break-keep text-body-sm text-neutral-600">
          저희 쪽 오류예요. 바로 확인하고 최대한 빨리 고칠게요. 잠시 후 다시 시도하거나 직접 작성해 주세요. 이번 시도는 횟수에서 빠지지 않아요.
        </p>
      </div>
    </div>
  );
}

const mask = (t: string) => t.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[이메일]").replace(/\d[\d\s-]{6,}\d/g, "[번호]");
function describeInput(raw: string) {
  const text = raw.trim();
  const link = /^https?:\/\/\S+$/.test(text) && URL.canParse(text) ? new URL(text) : null;
  return {
    input_kind: link ? (link.hostname.includes("instagram") ? "instagram" : link.hostname.includes("naver") ? "naver" : "other_link") : "text",
    input_length: text.length,
    input_preview: link ? `${link.hostname}${link.pathname}`.slice(0, 100) : mask(text).slice(0, 100),
  };
}
