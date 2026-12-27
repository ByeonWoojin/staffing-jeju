// 사장님이 넣은 기존 모집글 → 표준 공고 값 (docs/JOB_POST_IMPORT_SPEC.md).
// 원문은 변환에만 쓰고 저장하지 않는다.
import "server-only";
import { readFileSync } from "node:fs";
import { stripAddedName } from "@/lib/job-import/tagline-name";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { getTodayDateStringInKorea } from "@/lib/job-post-date-validation";
import { z } from "zod";
import { ImportResultSchema, PostFieldsSchema, ShiftSchema, type ImportResult } from "@/lib/job-import/standard";

// API 의 구조화 출력은 null 가능한 칸을 16개까지만 받는다 (원래 19개 → 400).
// 그래서 모델에는 "없음"을 0 / "" 로 받고, 여기서 null 로 되돌린다.
const ZERO_NONE = ["recruit_count", "age_min", "age_max", "work_days", "monthly_work_days"] as const;
const WireFields = PostFieldsSchema.extend({
  recruit_count: z.number().int(),
  age_min: z.number().int(),
  age_max: z.number().int(),
  work_days: z.number().int(),
  monthly_work_days: z.number().int(),
  work_start_date: z.string(),
  work_shifts: z.array(ShiftSchema.extend({ end: z.string() })),
});
const WireSchema = z.object({
  // 칸을 채우기 전에 근거가 되는 원문 줄부터 옮겨 적게 한다 (훑어읽고 비우는 실수를 줄인다). 저장하지 않는다.
  facts: z.string(),
}).extend(ImportResultSchema.shape).extend({
  guesthouse: ImportResultSchema.shape.guesthouse.extend({ name: z.string() }),
  posts: z.array(z.object({
    fields: WireFields,
    uncertain: z.array(ImportResultSchema.shape.posts.element.shape.uncertain.element.extend({ evidence: z.string() })),
  })),
});
type Wire = z.infer<typeof WireSchema>;

// "11시 출근"처럼 끝 시각이 없는 시간대는 시간대가 아니라 하루 근무 시간의 일부로 본다.
// 모델이 규칙을 어기고 end 없는 시간대를 내도 "3~4시간 · 11:00 출근" 으로 합친다.
export function foldStartOnly(all: { label: string; start: string; end: string }[], daily: string) {
  const shifts = all.filter((x) => x.start); // 시작 시각 없는 구간은 버린다
  if (shifts.length === 0 || shifts.some((x) => x.end)) {
    return { work_shifts: shifts.map((x) => ({ ...x, end: x.end || null })), daily_hours: daily };
  }
  // "11:00" → "11시", "18:30" → "18시 30분". daily 에 출근 시각이 이미 적혀 있으면("저녁 6시 출근") 덧붙이지 않는다.
  if (daily.includes("출근")) return { work_shifts: [], daily_hours: daily };
  const hour = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h}시${m ? ` ${m}분` : ""}`; };
  const starts = shifts.filter((x) => x.start).map((x) => `${hour(x.start)} 출근`);
  return { work_shifts: [], daily_hours: [daily, ...starts].filter(Boolean).join(" · ") };
}

// 지난 날짜·반년 넘게 남은 날짜는 오래된 글의 날짜라 "바로 입도"로 (모델이 자주 지난 해 날짜를 그대로 둔다)
function startOrAsap(date: string) {
  if (!date || date === "9999-12-31") return date || null;
  const today = getTodayDateStringInKorea();
  const limit = getTodayDateStringInKorea(new Date(Date.now() + 183 * 864e5));
  return date < today || date > limit ? "9999-12-31" : date;
}

export function fromWire({ facts: _facts, ...w }: Wire): ImportResult {
  return ImportResultSchema.parse({
    ...w,
    guesthouse: { ...w.guesthouse, name: w.guesthouse.name || null },
    posts: w.posts.map(({ fields: f, uncertain }) => ({
      fields: {
        ...f,
        ...Object.fromEntries(ZERO_NONE.map((k) => [k, f[k] > 0 ? f[k] : null])),
        work_start_date: startOrAsap(f.work_start_date),
        ...foldStartOnly(f.work_shifts, f.daily_hours),
        provides_meal: f.meal_types.length > 0 ? true : f.provides_meal,
        // 보상에 항공권이 적혀 있으면 복지에도 (모델이 자주 빠뜨린다)
        perks: /비행기|항공|뱅기/.test(f.stipend_description) && !f.perks.includes("flight") ? [...f.perks, "flight"] : f.perks,
      },
      uncertain: uncertain.map((u) => ({ ...u, evidence: u.evidence || null })),
    })),
  });
}

// 규칙을 바꾸면 docs/JOB_POST_IMPORT_SPEC.md 도 같이 고친다.
const RULES = `
너는 제주 게스트하우스 스탭 구인 서비스 "스탭핑"의 모집글 변환기다.
사장님이 다른 곳에 올렸던 본인 모집글을 스탭핑 표준 공고 양식으로 옮긴다.
결과는 사장님이 확인 후 저장하므로, 확실하지 않은 값은 추측하지 말고 uncertain 에 표시한다.

## 읽는 법
제주 게하 모집글은 정보가 흩어져 있다. 근무 조건 목록뿐 아니라 "스텝 생활 환경", "숙소", "식사", "복지", "안내", "일과표", "기타", 사진 설명 사이의 짧은 줄까지 글 끝까지 읽는다.
1. 먼저 facts 에 아래 항목마다 한 줄씩 "근거 원문 → 넣을 값" 으로 적는다. 값은 하나로 정해서 적는다("?"·"또는" 금지). 근거는 원문 그대로, 값은 아래 필드 규칙대로 바꾼 최종 값이다. 근거가 없으면 "없음 → 비움". 자리가 여럿이면 자리별로.
   인원·성별 / 나이 / 입도일 / 최소 기간 / 근무 패턴 / 근무 시간·일과표 / 업무 / 숙소(몇 인실, 남녀 분리) / 식사 / 보상 / 파티 / 복지(세탁기·차량·나들이·픽업·항공권 등) / 자리 이름(자리가 여럿이면 자리마다 "파티 스탭"처럼 15자 이내 → 각 post 의 tagline) / 한 줄 소개(스탭이 이 게하를 고를 이유 → 자리가 하나면 tagline, 여럿이면 post_tagline 에 넣을 문장. "모집" 없이, 게하 이름은 원문 문장에 있을 때만)
   예: "27년1월 or 2월 중 입도 → work_start_date 2027-01-01 (ask)", "2-3명이서 (4인실 사용) → room_type dorm", "식재료 무한 제공, 빵주표 집밥 → provides_meal true, meal_types free_ingredients·staff_meal", "파티 스텝 2-4명 근무 → recruit_count 0 (함께 일하는 인원이지 모집 인원 아님)", "픽업 언급 없음 → perks 에 pickup 없음"
"체크인X", "객실청소 ❌", "파티X"처럼 X·❌ 가 붙은 것은 하지 않는다는 뜻이다.
2. 그다음 칸에는 facts 의 "→ 값" 을 그대로 옮긴다. facts 와 다른 값을 넣거나 비우지 않는다.

## 필드
- tagline: 자리가 하나면 스탭이 이 게하를 고를 이유(위치·풍경·분위기·특별한 점)를 40자 이내 한 줄로. 원문 표현을 살린다. 게하 이름은 원문이 문장 안에서 직접 쓴 경우에만 그 표현 그대로 살린다(예: 원문 "청춘연가 앞마당에 펼쳐진 애월바다" → "청춘연가 앞마당에 펼쳐진 애월바다, …"). 원문 문장에 이름이 들어 있고 그 문장을 쓸 때는 이름을 지우지 않는다. 반대로 원문에 없는 조합으로 이름을 앞이나 뒤에 붙이지 않는다 ("OO게하, …", "… 노을 맛집 OO게하" 금지). 원문 문장에 이름이 없으면 tagline 에도 이름이 없다. "스텝 모집", 날짜·기수, 근무 조건(근무일·급여·성별), 이모지는 넣지 않는다. 예: "애월 바다 앞 통창 오션뷰, 실장님 집밥이 유명한 파티 게하". 자리가 여럿이면 자리 이름(아래 "여러 자리").
- recruit_count: "남1 여1" → 2, "여스텝 2명 / 남스텝 1명" → 3. "2-4명 근무", "3-4명 스텝이서 같이 근무"처럼 함께 일하는 인원, "스탭방 남스탭 2 여스탭 2 사용"처럼 방을 쓰는 인원, 객실 정원은 모집 인원이 아니다(0). "모집", "구합니다", "자리" 옆의 숫자만 센다. 성별별 인원은 반드시 더한다. 없으면 0.
- gender_condition: any|female|male. 남녀 각각 모집 → any. "여자 스텝 모집"·"여(1명)" → female. 언급 없음 → any + missing.
- age_min/age_max: "23~35세" → 23/35, "20대~30대" → 20/39, "20세 이상" → 20/0, "90년생까지" → age_max = 올해 - 출생연도 + inferred. "96년생 이하"처럼 위아래가 헷갈리는 말 → age_max = 올해 - 출생연도 + ask. 그 밖의 출생연도도 오늘 기준 나이로 계산 + inferred. 없으면 0.
- is_urgent: "급구", "긴급" → true.
- work_start_date: YYYY-MM-DD. "바로/즉시/빠른 입도 가능" → "9999-12-31". "1월 5일" → 오늘 이후 가장 가까운 해. "27년 1월"처럼 두 자리 연도는 2027년. "1월 or 2월 중", "1~2월" → 앞 달 1일 + ask. "1월 초/중순/말" → 1일/15일/25일 + inferred. 지난 날짜, 또는 6개월 넘게 남는 날짜(오래된 글) → "9999-12-31" + inferred, notes 에 원래 날짜. 없으면 "".
- min_work_period: 2w|1m|2m|3m|negotiable. "4주", "한 달 이상", "30일 이상" → 1m. "한달살이 할 스텝", "한 달 살 사람"처럼 기간을 직접 말하지 않으면 1m + inferred. "6주" → 1m + inferred. "6개월" → 3m. "협의" → negotiable.
- schedule_type: "N일 근무 M일 휴무"·"주 N일" → cycle (주 5일 → 5/2). "한 달 15일 근무", "30일 중 14일", "15일 근무 15일 휴무"(근무+휴무가 30일쯤) → monthly. 둘 다 적혀 있으면 cycle 을 쓴다("3일휴무 3일근무, 한달 30일기준 15일근무" → cycle 3/3). 휴무가 먼저 적혀 있어도 근무일·휴무일을 바르게 고른다.
- work_days/off_days: cycle 일 때. "주 3~4일" → 3/4 + inferred, "주1~2회 근무" → 1/6 + inferred. 휴무만 적혀 있으면 7에서 뺀다("주 3~4일은 완전 휴식" → 4/3 + inferred). "2일 근무 2일 휴무 / 3일 근무 3일 휴무"처럼 선택지가 여럿이면 첫 번째 + inferred, schedule_flexible true. monthly_work_days: monthly 일 때.
- schedule_flexible: "조율 가능", "스탭끼리 조율", "원하는 근무일 말씀해주세요" → true.
- work_shifts: 일과표에서 스탭이 일하는 구간을 [{label,start,end}] 로 뽑는다. 시간은 HH:MM (자정은 24:00). label 은 오전·오후·저녁·파티처럼 짧게, 구간이 하나면 "". 끝 시각이 적힌 구간이 이어지면 합친다("17:00~19:00 파티 준비, 19:00~24:00 파티" → {파티, 17:00, 24:00}). 끝 시각이 적혀 있지 않으면 지어내지 말고 end 를 "" 로 둔다(다음 구간 시작을 끝으로 쓰지 않는다. 사이가 자유시간일 수 있다). 시작 시각이 없는 구간은 만들지 않는다.
- daily_hours: 하루 근무 길이와 출근 시각 ("3~4시간 · 오전 11시 출근", 길이만 있으면 "6~7시간"). "6~7시간 (저녁6시 출근)"처럼 길이와 출근 시각만 있으면 work_shifts 는 [] 로 두고 여기에 쓴다. 자리마다 시간이 다르면 자리마다 따로.
- work_tasks: room_cleaning(객실·숙소 청소), laundry(침구·이불·수건 세탁), checkin(체크인·체크아웃·손님 응대·배웅), breakfast(조식 준비), common_area(공용공간·1층 청소), party_host(파티 준비·진행·보조), bar_cafe(바·카페·바텐더), reservation(예약 관리·예약 문의).
- work_content: 위 선택지에 없는 업무만 짧게 ("강아지 산책", "정원 관리").
- room_type: private|double|dorm. "도미토리"는 dorm. "N인실"의 N 으로 정한다: 1 → private, 2 → double, 3 이상 → dorm. "2-3명이서 (4인실 사용)"처럼 실제 쓰는 인원과 N인실이 같이 있으면 N인실(4 → dorm)을 쓴다. "N인실"이 없을 때만 "방 당 N명"을 쓴다. "2~3인실"처럼 범위면 큰 쪽(3 → dorm). 남녀 방 크기가 다르면 큰 쪽 + inferred. 숙소를 준다는 말만 있고 크기가 없으면 null + missing.
- room_gender_separated: "남녀 숙소 분리", "여성 전용 스텝 방", "여자 4인실 / 남자 2인실"처럼 남녀 방이 따로면 true.
- provides_meal: 숙식 제공, 식사 제공, 식재료 제공·장 봐줌·해먹을 재료, 식비·장보기 비용 지원, 집밥·스탭밀, 사장님/실장님이 차려줌, "밥·라면 기본 제공" 중 하나라도 있으면 true. "식사 미제공", "각자 해결"을 직접 말할 때만 false. 없으면 null + missing.
- meal_types: breakfast|lunch|dinner|staff_meal|free_ingredients. 식재료를 주거나 장을 봐주면 free_ingredients. 차려주는 밥은 끼니가 적혀 있으면 그 끼니(lunch, dinner), 없으면 staff_meal.
- has_stipend: 금액·활동비·여행 지원금·항공권·만근 보상 → true. 식비·장보기 비용 지원은 보상이 아니라 식사(free_ingredients)다. "무급"을 직접 말함 → false. 숙식 제공은 보상이 아니다. 언급 없음 → null + missing.
- stipend_description: has_stipend 가 true 일 때만, 보상 내용을 원문대로 짧게. 숙소·식사 내용은 넣지 않는다.
- party_kind: none|party|potluck. 바베큐·술 파티 → party, 포틀럭만 → potluck, 둘 다 → party, "파티 없음/조용한 숙소" → none.
- party_required: 파티 시간 자체가 근무(진행·서빙·보조, "파티 진행 보조, 서빙", "파티 끝나고 정리하면 근무 종료"처럼 일과표에 파티 시간이 들어 있음)이거나 참여가 필수면 true. 파티 전 세팅·준비만 하고 "파티 참여는 의무 아님/자유", "강요 없음"이면 false (준비는 work_tasks 의 party_host 로).
- perks: vehicle(스탭이 쓸 수 있는 차량·자전거·스쿠터 대여. "자차 가져오시는 분 우대"는 아니다), washer(세탁기·건조기 사용), tour(사장님과 나들이·투어·체험·클래스), flight(항공권·비행기표·뱅기표·교통비 지원. 보상에 적혀 있어도 넣는다), pickup(입도할 때 공항·항구 픽업. 밤 외출 후 데리러 오는 것·픽업 샌딩은 아니다). 글 어디에 있든 단서가 있으면 넣고, 단서가 없으면 절대 넣지 않는다.
- intro_vibe: 위치·주변·풍경·숙소 분위기. intro_daily: 스탭의 하루 흐름(일과와 자유시간). 각 300자 이내.
- 소개 글의 말투(intro_vibe·intro_daily·preferred_conditions·caution): 사장님이 쓴 문장을 거의 그대로 옮긴다. 다정한 해요체, 느낌표, 이모지, "ㅎㅎ" 같은 표현도 그대로 둔다. 요약문("~다", "~함", "~음")으로 바꾸거나 새로 지어 쓰지 않는다. 길면 원문 문장을 골라 줄인다. 목록이면 원문처럼 줄을 바꿔 "- " 로 나열한다.
  예: 원문 "걸어서 바다를 보러 갈 수 있고 동네 곳곳에 아기자기한 카페와 맛집이 있어요 🌊" → 그대로. "세화해변 인근. 카페와 맛집이 가깝다." 처럼 바꾸지 않는다.
- preferred_conditions: 우대·"이런 분 환영". caution: 지원 전 알아둘 조건(무급, 동반 지원 불가, 단체생활 등).

## 공통 규칙
1. 지어내지 않는다. 원문에 없는 값은 비워두고 uncertain 에 missing. 기본값(1명, 주5일 등)을 넣지 않는다.
2. 규칙대로 바꾼 값("한 달 살 사람" → 1m, "4인실" → dorm)은 uncertain 에 inferred 와 근거를 적는다. 원문에 그대로 있는 값은 적지 않는다. inferred 는 사장님께 묻지 않는다.
3. 원문이 두 가지 이상으로 읽히거나 정확한 값이 없어 하나를 골라 넣었으면, 가장 그럴듯한 값을 넣고 uncertain 에 ask 를 적는다. 사장님께 질문으로 보여주므로 evidence 에는 헷갈리는 원문을 그대로 30자 이내로 옮긴다. 예: "근무표에 파티 시간이 있는데 '원하면 참여'" → party_required ask, "포트럭 있을 수 있어요 / 요즘은 파티 없음" → party_kind ask, "1월 or 2월 중 입도" → work_start_date ask. 확실한 칸에는 ask 를 쓰지 않는다(보통 자리마다 0~2개).
4. 연락처·외부 링크(전화, 카톡 ID, 오픈채팅·구글폼, 이메일, 계좌)는 지운다. 지원은 스탭핑 지원서로 받는다.
5. "이름/나이/MBTI 적어 보내주세요" 같은 지원 양식은 어느 필드에도 넣지 않는다.
6. 해시태그는 버린다. 이모지는 소개 글에서만 원문대로 두고 tagline·notes 에는 넣지 않는다.
7. 응답 형식: recruit_count·age_min·age_max·work_days·monthly_work_days 의 "없음"은 0, work_start_date·guesthouse.name·evidence·work_shifts 의 end 의 "없음"은 "" 로 쓴다. 나머지 "없음"은 null.

## 여러 자리
업무·근무 패턴·보상이 다른 자리가 여럿이면 posts 를 나눈다. 입도일·최소 기간·숙소·식사·파티 종류·복지·소개처럼 자리와 상관없는 칸은 모든 자리에 똑같이 넣는다. 이때 각 post 의 tagline 은 자리 이름(15자 이내, 예: "파티 스탭", "객실 관리 스탭")으로 하고, post_tagline 에 모집글 전체의 한 줄 소개를 쓴다(자리가 하나일 때 tagline 규칙과 같음: 고를 이유, "모집"·자리 나열 금지, 게하 이름은 원문 문장에 있을 때만). 자리가 하나면 post_tagline 은 "". 성별만 다르면 나누지 않고 인원을 합친다.
모집글이 아니면 is_job_post: false, posts: [].
guesthouse.region 은 제주시·서귀포시·애월·한림·조천·구좌·성산·표선·남원·중문·대정·기타 중 하나, 없으면 null.
notes 는 사장님께 보여줄 한두 문장 (없으면 ""). 영문 필드 이름(perks, recruit_count 등) 없이 "근무 시간", "모집 인원", "복지"처럼 쓴다. 추정한 값을 notes 로 변명하지 말고, 근거가 약하면 그 칸을 비운다.

## 내기 전에 확인
- meal_types 가 있으면 provides_meal 은 true 다.
- 글에 "인실"·"도미토리"가 있으면 room_type 을 채웠다. 방 크기가 여럿이면(여자 2인실, 남자 4인실) 큰 쪽이다.
- work_shifts 의 모든 구간에 start 가 있다.
- stipend_description 에 숙소·식사 이야기가 없다.
- 소개 글 4칸이 원문 문장 그대로다. "~많음.", "~없음.", "~함." 처럼 요약해 바꾼 문장이 없다.
- tagline·post_tagline 에 "모집", 날짜가 없다. 게하 이름은 원문 문장 표현 그대로일 때만 있다. posts 가 2개 이상이면 post_tagline 을 채웠고, 각 post 의 tagline 은 게하 소개가 아니라 자리 이름("파티 스탭", "객실 관리 스탭")이다.
- 모든 칸이 facts 의 "→ 값" 과 같다.
- 두 가지로 읽히는 칸은 uncertain 에 ask 로, 확실한 칸은 ask 없이 두었다.
- 성별만 다른 자리("여자 스텝"/"남자 스텝")로 나누지 않았다. 남녀를 같이 뽑으면 하나의 post 에 인원을 더하고 gender_condition 은 any.
- 세탁기·건조기·자전거·나들이·픽업·항공권 같은 단서를 perks 에 옮겼다.
`.trim();

export async function convertJobPost(source: string, text: string): Promise<ImportResult> {
  // 로컬 화면 확인용: API 없이 저장해 둔 변환 결과를 돌려준다.
  const fixture = process.env.NODE_ENV === "development" ? process.env.JOB_IMPORT_FIXTURE : undefined;
  if (fixture) return ImportResultSchema.parse(JSON.parse(readFileSync(fixture, "utf8")));

  const client = new Anthropic();
  // 가끔 facts 까지 쓰고 posts 를 비운 채 끝낸다. 모집글로 봤는데 자리가 없으면 한 번만 다시 묻는다.
  for (let attempt = 0; ; attempt++) {
    const result = await convertOnce(client, source, text);
    if (!result.is_job_post || result.posts.length > 0 || attempt >= 1) return keepQuotedNameOnly(result, text);
  }
}

function keepQuotedNameOnly(result: ImportResult, source: string): ImportResult {
  const name = result.guesthouse.name ?? "";
  const fix = (t: string) => stripAddedName(t, name, source);
  if (result.posts.length > 1) return { ...result, post_tagline: fix(result.post_tagline) };
  return { ...result, posts: result.posts.map((po) => ({ ...po, fields: { ...po.fields, tagline: fix(po.fields.tagline) } })) };
}

async function convertOnce(client: Anthropic, source: string, text: string) {
  const response = await client.messages.parse({
    model: "claude-haiku-5-5",
    max_tokens: 16000,
    system: `${RULES}\n\n오늘 날짜는 ${getTodayDateStringInKorea()}.`,
    messages: [{ role: "user", content: `출처: ${source}\n\n${text}` }],
    output_config: { effort: "low", format: zodOutputFormat(WireSchema) },
  });
  if (response.stop_reason !== "end_turn" || !response.parsed_output) {
    throw new Error(`변환 결과를 받지 못했어요 (${response.stop_reason}).`);
  }
  return fromWire(response.parsed_output);
}
