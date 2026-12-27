// 로컬 Supabase 전용 테스트 계정 시드: node --env-file=.env.development.local scripts/dev-seed-local.mjs
// owner-new: 가입 직후(프로필 없음) / owner: 가상 게하 + 공고 1개 / staff: 스탭 프로필
// 로그인은 http://localhost:3000/dev/login (비밀번호는 .env.development.local 의 DEV_TEST_PASSWORD)
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) throw new Error(`로컬 Supabase 가 아닙니다: ${url}`);
const password = process.env.DEV_TEST_PASSWORD;
if (!password) throw new Error("DEV_TEST_PASSWORD 가 없습니다.");
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function ensureUser(email, name) {
  const { data: list } = await db.auth.admin.listUsers();
  const found = list.users.find((u) => u.email === email);
  if (found) return found.id;
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
  if (error) throw error;
  return data.user.id;
}
const must = ({ error }) => { if (error) throw error; };

await ensureUser("owner-new@staffing.test", "새사장님");

const ownerId = await ensureUser("owner@staffing.test", "테스트사장님");
must(await db.from("profiles").upsert({ id: ownerId, role: "owner", name: "테스트사장님", email: "owner@staffing.test" }));
const { data: gh, error: ghErr } = await db.from("guesthouses").upsert(
  { owner_id: ownerId, name: "테스트 바다게스트하우스", region: "애월", address_text: "제주시 애월읍 테스트로 1", contact_method: "스탭핑 지원서" },
  { onConflict: "owner_id" },
).select("id").single();
if (ghErr) throw ghErr;
const { count } = await db.from("job_posts").select("id", { count: "exact", head: true }).eq("owner_id", ownerId);
if (!count) {
  must(await db.from("job_posts").insert({
    guesthouse_id: gh.id, owner_id: ownerId, slug: `test-bada-${Date.now()}`,
    title: "애월 바다 앞 소규모 게하 스탭 모집", recruit_count: 2, gender_condition: "any", age_condition: "20대~30대",
    work_start_date: "9999-12-31", min_work_period: "1개월 이상", work_content: "객실 청소, 체크인 응대", work_time: "10:00~14:00",
    work_days_per_week: 3, off_days_per_week: 3, stipend_type: "none", provides_accommodation: true, provides_meal: true,
    has_party: false, description: "로컬 테스트용 가상 공고입니다.",
  }));
}

const staffId = await ensureUser("staff@staffing.test", "테스트스탭");
must(await db.from("profiles").upsert({ id: staffId, role: "staff", name: "테스트스탭", email: "staff@staffing.test" }));

console.log("테스트 계정 준비 완료 → http://localhost:3000/dev/login");
