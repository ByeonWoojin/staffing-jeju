import "server-only";

import { createSign } from "node:crypto";

// GA4 Data API를 REST로 직접 부른다 (서비스 계정 JWT → 액세스 토큰 → batchRunReports)
// ponytail: 캐시 없이 조회 때마다 부른다. 관리자 몇 명이 가끔 보는 화면이라 충분, 느려지면 unstable_cache로 감싸기.

const ENV_KEYS = [
  "GA4_PROPERTY_ID",
  "GA_SERVICE_ACCOUNT_EMAIL",
  "GA_SERVICE_ACCOUNT_PRIVATE_KEY",
] as const;

export const KEY_EVENTS = [
  "job_list_view",
  "job_detail_view",
  "application_start",
  "application_submit",
  "sign_up",
  "job_post_start",
  "job_post_create",
] as const;

export const missingGaEnv = () => ENV_KEYS.filter((key) => !process.env[key]?.trim());

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

async function getAccessToken() {
  const email = process.env.GA_SERVICE_ACCOUNT_EMAIL!;
  const privateKey = process.env.GA_SERVICE_ACCOUNT_PRIVATE_KEY!.replace(/\\n/g, "\n");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/analytics.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }))}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
    cache: "no-store",
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`Google 인증 실패: ${payload.error_description ?? payload.error ?? response.status}`);
  return payload.access_token as string;
}

type GaRow = { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] };
type GaReport = { rows?: GaRow[] };

const num = (row: GaRow, index: number) => Number(row.metricValues?.[index]?.value ?? 0);
const dim = (row: GaRow, index = 0) => row.dimensionValues?.[index]?.value ?? "";

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const daysAgo = (days: number) => isoDate(new Date(Date.now() - days * 86_400_000));

export type GaDashboard = {
  range: { start: string; end: string };
  totals: Record<"users" | "newUsers" | "sessions" | "pageViews", { now: number; before: number }>;
  daily: { date: string; users: number; sessions: number; pageViews: number }[];
  sources: { label: string; sessions: number; users: number }[];
  pages: { path: string; views: number; users: number }[];
  events: Record<string, { count: number; users: number }>;
};

// 기간: 어제까지 N일 (오늘은 집계 중이라 뺀다), 비교는 그 직전 N일
export async function loadGaDashboard(days: number): Promise<GaDashboard> {
  const range = { startDate: daysAgo(days), endDate: daysAgo(1) };
  const previous = { startDate: daysAgo(days * 2), endDate: daysAgo(days + 1) };
  const token = await getAccessToken();
  const response = await fetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${process.env.GA4_PROPERTY_ID!.trim()}:batchRunReports`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: [
          {
            dateRanges: [range, previous],
            metrics: [{ name: "totalUsers" }, { name: "newUsers" }, { name: "sessions" }, { name: "screenPageViews" }],
          },
          {
            dateRanges: [range],
            dimensions: [{ name: "date" }],
            metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }],
            orderBys: [{ dimension: { dimensionName: "date" } }],
          },
          {
            dateRanges: [range],
            dimensions: [{ name: "sessionSourceMedium" }],
            metrics: [{ name: "sessions" }, { name: "totalUsers" }],
            orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
            limit: 10,
          },
          {
            dateRanges: [range],
            dimensions: [{ name: "pagePath" }],
            metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
            orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
            limit: 15,
          },
          {
            dateRanges: [range],
            dimensions: [{ name: "eventName" }],
            metrics: [{ name: "eventCount" }, { name: "totalUsers" }],
            dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: [...KEY_EVENTS] } } },
          },
        ],
      }),
      cache: "no-store",
    },
  );
  const payload = await response.json();
  if (!response.ok) throw new Error(`GA Data API 오류: ${payload.error?.message ?? response.status}`);
  const [totalsReport, dailyReport, sourceReport, pageReport, eventReport] = payload.reports as GaReport[];

  // 날짜 범위가 둘이면 GA가 dateRange 차원(date_range_0/1)을 붙여 돌려준다
  const totalsRow = (key: string) => totalsReport.rows?.find((row) => dim(row) === key);
  const now = totalsRow("date_range_0");
  const before = totalsRow("date_range_1");
  const pair = (index: number) => ({ now: now ? num(now, index) : 0, before: before ? num(before, index) : 0 });

  const byDate = new Map((dailyReport.rows ?? []).map((row) => [dim(row), row]));
  const daily = Array.from({ length: days }, (_, offset) => {
    const date = daysAgo(days - offset);
    const row = byDate.get(date.replaceAll("-", ""));
    return { date, users: row ? num(row, 0) : 0, sessions: row ? num(row, 1) : 0, pageViews: row ? num(row, 2) : 0 };
  });

  return {
    range: { start: range.startDate, end: range.endDate },
    totals: { users: pair(0), newUsers: pair(1), sessions: pair(2), pageViews: pair(3) },
    daily,
    sources: (sourceReport.rows ?? []).map((row) => ({ label: dim(row), sessions: num(row, 0), users: num(row, 1) })),
    pages: (pageReport.rows ?? []).map((row) => ({ path: dim(row), views: num(row, 0), users: num(row, 1) })),
    events: Object.fromEntries((eventReport.rows ?? []).map((row) => [dim(row), { count: num(row, 0), users: num(row, 1) }])),
  };
}
