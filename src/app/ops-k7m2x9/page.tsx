import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageHeader, Section } from "@/components/ui";
import { cn } from "@/lib/cn";
import { getCurrentAuthUser } from "@/lib/auth/onboarding";
import { loadGaDashboard, missingGaEnv, type GaDashboard } from "@/lib/analytics/ga-data";
import { privatePageMetadata } from "@/lib/seo/private-metadata";

export const dynamic = "force-dynamic";
export const metadata = privatePageMetadata;

const PERIODS = [7, 28, 90] as const;
const COLORS = { users: "#e35336", sessions: "#262626", pageViews: "#a3a3a3" };
const fmt = (value: number) => new Intl.NumberFormat("ko-KR").format(Math.round(value));
const pct = (num: number, den: number) => (den ? Math.round((num / den) * 1000) / 10 : 0);

export default async function AdminMetricsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  // 일부러 추측하기 어려운 경로 + 권한 없으면 로그인 여부와 상관없이 404 (페이지가 있다는 것도 숨긴다)
  const user = await getCurrentAuthUser();
  if (!user) notFound();
  // METRICS_ADMIN_EMAILS에 적힌 로그인 계정만 볼 수 있다
  const allowed = (process.env.METRICS_ADMIN_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes((user.email ?? "").toLowerCase())) notFound();

  const requested = Number((await searchParams).days);
  const days = PERIODS.find((period) => period === requested) ?? 28;
  const missing = missingGaEnv();

  let data: GaDashboard | null = null;
  let error: string | null = null;
  if (!missing.length) {
    try {
      data = await loadGaDashboard(days);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : "GA 데이터를 불러오지 못했습니다.";
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 md:px-6">
      <PageHeader
        title="핵심 지표"
        description={data ? `Google Analytics · ${data.range.start} ~ ${data.range.end} (직전 ${days}일과 비교)` : "Google Analytics"}
        action={
          <nav aria-label="기간" className="flex gap-1 rounded-md border border-neutral-100 bg-neutral-0 p-1">
            {PERIODS.map((period) => (
              <Link key={period} href={`?days=${period}`} aria-current={period === days ? "page" : undefined}
                className={cn("rounded px-3 py-1.5 text-body-sm", period === days ? "bg-neutral-900 text-neutral-0" : "text-neutral-600 hover:bg-neutral-50")}>
                {period}일
              </Link>
            ))}
          </nav>
        }
      />
      {missing.length > 0 && <SetupGuide missing={missing} />}
      {error && (
        <Card className="border-primary-500/40">
          <p className="text-title text-neutral-900">GA 데이터를 불러오지 못했어요</p>
          <p className="mt-1 text-body-sm text-neutral-600">{error}</p>
          <p className="mt-3 text-body-sm text-neutral-500">서비스 계정 이메일이 GA4 속성의 사용자(뷰어 이상)로 추가돼 있는지, 속성 ID가 숫자 ID인지 확인하세요.</p>
        </Card>
      )}
      {data && <Dashboard data={data} />}
    </main>
  );
}

function SetupGuide({ missing }: { missing: string[] }) {
  return (
    <Card padding="lg">
      <p className="text-title text-neutral-900">GA Data API 연결이 필요해요</p>
      <p className="mt-1 text-body-sm text-neutral-600">수집(gtag)은 연결돼 있지만, 지표를 읽어 오려면 서버 환경변수가 더 필요합니다. 빠진 값:</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {missing.map((key) => <li key={key}><code className="rounded bg-neutral-50 px-2 py-1 text-caption text-neutral-900">{key}</code></li>)}
      </ul>
      <ol className="mt-4 list-decimal space-y-1 pl-5 text-body-sm text-neutral-700">
        <li>Google Cloud 콘솔에서 프로젝트를 고르고 <b>Google Analytics Data API</b>를 사용 설정합니다.</li>
        <li>서비스 계정을 만들고 JSON 키를 발급합니다. <code>client_email</code> → <code>GA_SERVICE_ACCOUNT_EMAIL</code>, <code>private_key</code> → <code>GA_SERVICE_ACCOUNT_PRIVATE_KEY</code> (줄바꿈은 <code>\n</code> 그대로 둬도 됩니다).</li>
        <li>GA4 관리 → 속성 액세스 관리에서 그 서비스 계정 이메일을 <b>뷰어</b>로 추가합니다.</li>
        <li>GA4 관리 → 속성 세부정보의 <b>숫자 속성 ID</b>를 <code>GA4_PROPERTY_ID</code>에 넣습니다 (측정 ID <code>G-…</code>와 다릅니다).</li>
        <li><code>.env.local</code>과 배포 환경(Vercel)에 넣고 서버를 다시 시작합니다.</li>
      </ol>
    </Card>
  );
}

function Dashboard({ data }: { data: GaDashboard }) {
  const kpis = [
    { label: "방문자", hint: "기간 중 한 번이라도 들어온 사람", value: data.totals.users },
    { label: "신규 방문자", hint: "처음 들어온 사람", value: data.totals.newUsers },
    { label: "세션", hint: "방문 횟수", value: data.totals.sessions },
    { label: "페이지뷰", hint: "본 페이지 수", value: data.totals.pageViews },
  ];
  const e = (name: string) => data.events[name]?.users ?? 0;
  const applyFunnel = [
    { label: "공고 목록", users: e("job_list_view") },
    { label: "공고 상세", users: e("job_detail_view") },
    { label: "지원 시작", users: e("application_start") },
    { label: "지원 완료", users: e("application_submit") },
  ];
  const ownerFunnel = [
    { label: "공고 작성 시작", users: e("job_post_start") },
    { label: "공고 등록", users: e("job_post_create") },
  ];
  const sourceTotal = data.sources.reduce((sum, row) => sum + row.sessions, 0);

  return (
    <>
      <Section title="요약">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpis.map((kpi) => {
            const change = kpi.value.before ? Math.round(((kpi.value.now - kpi.value.before) / kpi.value.before) * 100) : null;
            return (
              <Card key={kpi.label}>
                <p className="text-body-sm text-neutral-500" title={kpi.hint}>{kpi.label}</p>
                <p className="mt-1 text-h2 tabular-nums text-neutral-900">{fmt(kpi.value.now)}</p>
                <p className="mt-1 text-caption tabular-nums text-neutral-500">
                  직전 대비{" "}
                  <span className={cn("font-semibold", change === null || change === 0 ? "" : change > 0 ? "text-success" : "text-primary-600")}>
                    {change === null ? "—" : `${change > 0 ? "+" : ""}${change}%`}
                  </span>
                </p>
              </Card>
            );
          })}
        </div>
      </Section>

      <Section title="일별 추이" description="같은 사람이 하루에 여러 번 와도 방문자는 한 번만 셉니다. 점에 마우스를 올리면 값이 보여요.">
        <Card>
          <div className="mb-2 flex flex-wrap gap-4 text-caption text-neutral-600">
            {([["users", "방문자"], ["sessions", "세션"], ["pageViews", "페이지뷰"]] as const).map(([key, label]) => (
              <span key={key} className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: COLORS[key] }} />{label}</span>
            ))}
          </div>
          <LineChart rows={data.daily} />
        </Card>
      </Section>

      <Section title="전환" description="이벤트를 한 번 이상 남긴 사람 수와 앞 단계 대비 비율">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card><p className="mb-3 text-title text-neutral-900">스탭 지원 흐름</p><Funnel steps={applyFunnel} /></Card>
          <Card>
            <p className="mb-3 text-title text-neutral-900">사장님 공고 흐름</p>
            <Funnel steps={ownerFunnel} />
            <p className="mt-4 text-body-sm text-neutral-600">회원가입 <b className="tabular-nums text-neutral-900">{fmt(e("sign_up"))}명</b></p>
          </Card>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="유입 경로" description="소스 / 매체별 세션">
          <Card>
            <BarList items={data.sources.map((row) => ({ label: row.label, value: row.sessions, text: `${fmt(row.sessions)} · ${pct(row.sessions, sourceTotal)}%` }))} />
          </Card>
        </Section>
        <Section title="인기 페이지" description="페이지뷰 상위 15개 (공고 상세는 /jobs/…)">
          <Card>
            <BarList items={data.pages.map((row) => ({ label: row.path, value: row.views, text: `${fmt(row.views)}회 · ${fmt(row.users)}명` }))} />
          </Card>
        </Section>
      </div>
    </>
  );
}

function Funnel({ steps }: { steps: { label: string; users: number }[] }) {
  const top = Math.max(1, steps[0]?.users ?? 0);
  return (
    <ol className="space-y-2">
      {steps.map((step, index) => (
        <li key={step.label} className="grid grid-cols-[96px_1fr_auto] items-center gap-2 text-body-sm">
          <span className="text-neutral-700">{step.label}</span>
          <span className="h-5 rounded bg-neutral-50"><span className="block h-full rounded bg-primary-500" style={{ width: `${Math.max(1, (step.users / top) * 100)}%` }} /></span>
          <span className="tabular-nums text-neutral-700">
            {fmt(step.users)}명{index > 0 && <span className="ml-1 text-neutral-500">({pct(step.users, steps[index - 1].users)}%)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function BarList({ items }: { items: { label: string; value: number; text: string }[] }) {
  if (!items.length) return <p className="text-body-sm text-neutral-500">아직 데이터가 없어요.</p>;
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.label} className="grid grid-cols-[minmax(80px,40%)_1fr_auto] items-center gap-2 text-body-sm">
          <span className="truncate text-right text-neutral-700" title={item.label}>{item.label}</span>
          <span className="h-4"><span className="block h-full min-w-0.5 rounded bg-neutral-800" style={{ width: `${(item.value / max) * 100}%` }} /></span>
          <span className="whitespace-nowrap tabular-nums text-neutral-700">{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

// 의존성 없는 SVG 꺾은선 (네키 핵심지표 차트와 같은 방식, 서버 렌더라 hover는 <title>로)
function LineChart({ rows }: { rows: GaDashboard["daily"] }) {
  const W = 800, H = 220, m = { top: 12, right: 12, bottom: 24, left: 48 };
  const rawMax = Math.max(0, ...rows.flatMap((row) => [row.users, row.sessions, row.pageViews]));
  const step = rawMax > 0 ? 10 ** Math.floor(Math.log10(rawMax)) : 1;
  const max = [1, 2, 2.5, 5, 10].map((n) => n * step).find((n) => n >= rawMax) ?? 1;
  const x = (i: number) => m.left + (rows.length > 1 ? (i / (rows.length - 1)) * (W - m.left - m.right) : 0);
  const y = (v: number) => m.top + (1 - v / max) * (H - m.top - m.bottom);
  const every = Math.ceil(rows.length / 10);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="일별 방문자·세션·페이지뷰 추이">
      {[0, 0.25, 0.5, 0.75, 1].map((r) => (
        <g key={r}>
          <line x1={m.left} x2={W - m.right} y1={y(max * r)} y2={y(max * r)} stroke="#f5f5f5" />
          <text x={m.left - 6} y={y(max * r)} dy="0.32em" textAnchor="end" fontSize="11" fill="#737373">{fmt(max * r)}</text>
        </g>
      ))}
      {rows.map((row, i) => (rows.length - 1 - i) % every === 0 && (
        <text key={row.date} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="#737373">{`${Number(row.date.slice(5, 7))}/${Number(row.date.slice(8))}`}</text>
      ))}
      {(["pageViews", "sessions", "users"] as const).map((key) => (
        <g key={key}>
          <polyline fill="none" stroke={COLORS[key]} strokeWidth={2} points={rows.map((row, i) => `${x(i)},${y(row[key])}`).join(" ")} />
          {rows.map((row, i) => (
            <circle key={row.date} cx={x(i)} cy={y(row[key])} r={rows.length <= 31 ? 3 : 2} fill={COLORS[key]}>
              <title>{`${row.date} · 방문자 ${fmt(row.users)} · 세션 ${fmt(row.sessions)} · 페이지뷰 ${fmt(row.pageViews)}`}</title>
            </circle>
          ))}
        </g>
      ))}
    </svg>
  );
}
