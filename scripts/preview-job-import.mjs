// node scripts/preview-job-import.mjs <원문 폴더> <결과 폴더> <출력.html>
// 변환 결과(JSON)를 표준 공고 화면처럼 그려 원문과 나란히 보여준다. 노란색 = 사장님 확인 필요(필수 필드의 inferred/missing).
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const [srcDir, outDir, htmlPath] = process.argv.slice(2);
const L = {
  min_work_period: { "2w": "2주 이상", "1m": "1개월 이상", "2m": "2개월 이상", "3m": "3개월 이상", negotiable: "기간 협의" },
  gender: { any: "성별 무관", female: "여성", male: "남성" },
  tasks: { room_cleaning: "객실 청소", laundry: "침구·세탁", checkin: "체크인·응대", breakfast: "조식", common_area: "공용공간 정리", party_host: "파티 진행", bar_cafe: "바·카페", reservation: "예약 관리" },
  meals: { breakfast: "조식", lunch: "점심", dinner: "저녁", staff_meal: "스탭밀", free_ingredients: "식재료 자유" },
  room: { private: "개인실", double: "2인실", dorm: "다인실" },
  party: { none: "파티 없음", party: "파티", potluck: "포틀럭" },
  perks: { vehicle: "차량·자전거", washer: "세탁기", tour: "투어·체험", flight: "항공권·교통비", pickup: "픽업" },
};
const REQUIRED = ["tagline", "recruit_count", "gender_condition", "work_start_date", "min_work_period", "schedule_type", "work_days", "off_days", "monthly_work_days", "work_shifts", "work_tasks", "has_stipend", "provides_meal", "party_kind"];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function hours(shifts) {
  let m = 0;
  for (const { start, end } of shifts) {
    if (!start || !end) continue;
    const [a, b] = [start, end].map((t) => { const [h, mm] = t.split(":").map(Number); return h * 60 + mm; });
    m += (b > a ? b - a : b + 1440 - a);
  }
  return m ? `하루 약 ${Math.round((m / 60) * 10) / 10}시간` : "";
}

function renderPost(p, gh) {
  const f = p.fields, meta = p.meta ?? {};
  const flag = (...keys) => keys.some((k) => REQUIRED.includes(k) && ["inferred", "missing"].includes(meta[k]?.status));
  const tip = (...keys) => keys.map((k) => meta[k] && meta[k].status !== "found" ? `${k}: ${meta[k].status}${meta[k].evidence ? ` (${meta[k].evidence})` : ""}` : "").filter(Boolean).join("\n");
  const cell = (label, value, ...keys) => `<div class="row ${flag(...keys) ? "warn" : ""}" title="${esc(tip(...keys))}"><span>${label}</span><b>${value || '<i class="empty">비어 있음</i>'}</b></div>`;
  const chips = (arr, map) => (arr ?? []).map((v) => `<em>${esc(map[v] ?? v)}</em>`).join("");
  const date = f.work_start_date === "9999-12-31" ? "바로 입도" : f.work_start_date;
  const age = f.age_min || f.age_max ? `${f.age_min ?? ""}~${f.age_max ?? ""}세` : "";
  const sched = f.schedule_type === "monthly" ? `한 달 ${f.monthly_work_days}일 근무` : f.schedule_type === "cycle" ? `${f.work_days}일 근무 · ${f.off_days}일 휴무` : "";
  const shifts = (f.work_shifts ?? []).map((s) => `${s.label ? `${esc(s.label)} ` : ""}${s.start}~${s.end ?? ""}`).join(" / ");
  const tags = [date, L.min_work_period[f.min_work_period], sched, f.has_stipend ? "급여 있음" : f.has_stipend === false ? "무급" : "", f.provides_meal ? "식사 제공" : "", L.party[f.party_kind], L.gender[f.gender_condition], f.is_urgent ? "급구" : ""].filter(Boolean);
  const intro = (t, v) => v ? `<h4>${t}</h4><p>${esc(v)}</p>` : "";
  return `<article class="post">
    <div class="card">
      <div class="thumb">${esc(gh?.region ?? "")}</div>
      <div><div class="title ${flag("tagline") ? "warn" : ""}">[${esc(gh?.region ?? "지역?")}] ${esc(gh?.name ?? "게하 이름?")} · ${esc(f.tagline)}</div>
      <div class="tags">${tags.map((t) => `<em>${esc(t)}</em>`).join("")}</div></div>
    </div>
    <div class="grid">
      ${cell("모집", `${f.recruit_count ?? "?"}명 · ${L.gender[f.gender_condition] ?? ""}${age ? ` · ${age}` : ""}`, "recruit_count", "gender_condition")}
      ${cell("입도", date, "work_start_date")}
      ${cell("최소 기간", L.min_work_period[f.min_work_period], "min_work_period")}
      ${cell("근무 패턴", `${sched}${f.schedule_flexible ? " (조율 가능)" : ""}`, "schedule_type", "work_days", "off_days", "monthly_work_days")}
      ${cell("시간", `${esc(shifts || f.daily_hours || "")} <small>${hours(f.work_shifts ?? [])}</small>`, "work_shifts")}
      ${cell("업무", chips(f.work_tasks, L.tasks) + (f.work_content ? ` ${esc(f.work_content)}` : ""), "work_tasks")}
      ${cell("숙소", [L.room[f.room_type], f.room_gender_separated ? "남녀 분리" : ""].filter(Boolean).join(" · ") || "제공", "room_type")}
      ${cell("식사", f.provides_meal ? chips(f.meal_types, L.meals) || "제공" : f.provides_meal === false ? "없음" : "", "provides_meal")}
      ${cell("급여·보상", f.has_stipend ? esc(f.stipend_description || "있음") : f.has_stipend === false ? "무급" : "", "has_stipend")}
      ${cell("파티", `${L.party[f.party_kind] ?? ""}${f.party_kind && f.party_kind !== "none" ? (f.party_required ? " · 스탭 참여 필수" : f.party_required === false ? " · 참여 자유" : "") : ""}`, "party_kind")}
      ${cell("복지", chips(f.perks, L.perks))}
    </div>
    ${intro("분위기·위치", f.intro_vibe)}${intro("하루 일과", f.intro_daily)}${intro("이런 분을 찾아요", f.preferred_conditions)}${intro("지원 전 알아두세요", f.caution)}
  </article>`;
}

const sections = readdirSync(outDir).filter((f) => f.endsWith(".json")).sort().map((file) => {
  const name = file.replace(/\.json$/, "");
  const out = JSON.parse(readFileSync(path.join(outDir, file), "utf8"));
  const srcFile = path.join(srcDir, `${name}.txt`);
  const src = existsSync(srcFile) ? readFileSync(srcFile, "utf8") : "";
  const body = out.is_job_post ? out.posts.map((p) => renderPost(p, out.guesthouse)).join("") : `<p class="warn">모집글이 아님: ${esc(out.notes)}</p>`;
  return `<section><h2>${esc(name)} <small>${out.posts?.length > 1 ? `자리 ${out.posts.length}개로 나눔` : ""}</small></h2>
    <div class="cols"><pre>${esc(src)}</pre><div>${body}${out.notes ? `<p class="note">AI 메모: ${esc(out.notes)}</p>` : ""}</div></div></section>`;
}).join("");

writeFileSync(htmlPath, `<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><title>공고 변환 미리보기</title>
<style>
body{font-family:Pretendard,-apple-system,system-ui,sans-serif;color:#262626;background:#fafafa;margin:0;padding:24px;line-height:1.5}
h1{font-size:20px}h2{font-size:16px;margin:32px 0 8px}h2 small{color:#e35336;font-weight:600}
.legend{font-size:13px;color:#737373}.legend b{background:#fff4c2;padding:2px 6px;border-radius:4px}
.cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:16px;align-items:start}
pre{white-space:pre-wrap;font:12px/1.55 ui-monospace,monospace;background:#fff;border:1px solid #e5e5e5;border-radius:8px;padding:12px;max-height:720px;overflow:auto;margin:0}
.post{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:16px;margin-bottom:12px}
.card{display:flex;gap:12px;align-items:center;padding-bottom:12px;border-bottom:1px solid #f0f0f0}
.thumb{width:64px;height:48px;border-radius:8px;background:#fff3f0;color:#c93e24;font-size:12px;font-weight:700;display:grid;place-items:center;flex:none}
.title{font-weight:700}.tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
em{font-style:normal;font-size:12px;background:#f5f5f5;border-radius:999px;padding:2px 8px;margin-right:2px}
.grid{display:grid;gap:2px;margin:12px 0}.row{display:grid;grid-template-columns:84px 1fr;gap:8px;padding:6px 8px;border-radius:6px;font-size:14px}
.row span{color:#737373}.row b{font-weight:500}.row small{color:#737373;margin-left:6px}
.warn{background:#fff4c2}.empty{color:#b45309;font-style:normal}
h4{margin:14px 0 4px;font-size:13px;color:#c93e24}p{margin:0;font-size:14px;white-space:pre-wrap}
.note{font-size:13px;color:#737373;margin-top:8px}
</style>
<h1>기존 모집글 → 스탭핑 표준 공고 변환 미리보기</h1>
<p class="legend">왼쪽 원문, 오른쪽 변환 결과. <b>노란 칸</b> = 사장님 확인 필요 (마우스를 올리면 AI 근거). 내부 확인용, 공개 금지.</p>
${sections}</html>`);
console.log("wrote", htmlPath);
