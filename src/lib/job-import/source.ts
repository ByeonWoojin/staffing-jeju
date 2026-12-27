// 사장님이 넣은 링크 하나에서 본문을 가져온다. 목록 수집은 하지 않는다.
// 못 가져오면 null → 화면이 "글 내용을 복사해서 넣어주세요"로 바꾼다.
import "server-only";
import { htmlToText, scrubContacts } from "../../../scripts/lib/parse-cafe-post.mjs";
import { createHash } from "node:crypto";
import { INSTAGRAM_POST, captionFromEmbedHtml, mediaIdFromShortcode, shortcodeFrom } from "./instagram";
import { readState, writeState } from "./crawler-state";

// 크롤러가 이어 쓰던 네이버 쿠키 저장본. NID_SES 는 요청마다 새로 내려오므로 받아서 다시 저장한다.
const NAVER_FILE = "naver-cookie.json";
type NaverCookie = { base?: string; NID_AUT: string; NID_SES: string };
// 인스타 세션이 막힌 기록. 어떤 세션이 막혔는지만 해시로 남겨, 새 세션으로 바꾸면 자동으로 풀린다.
const IG_FILE = "instagram-status.json";
const sessionTag = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

export type SourceText = { source: string; text: string; images: string[] };
type Fetched = { text: string; images: string[] } | null;

// 카페 본문 사진 (스마트에디터 이미지만, 움짤 제외). 게시할 때 서버가 받아 저장한다.
function cafeImages(html: string) {
  return (html.match(/<img[^>]+>/g) ?? [])
    .filter((tag) => /class="[^"]*se-image-resource/.test(tag))
    .map((tag) => /src="([^"]+)"/.exec(tag)?.[1]?.replace(/&amp;/g, "&") ?? "")
    .filter((src) => src && !/\.gif(\?|$)/i.test(src));
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124 Safari/537.36";

export function detectSource(input: string): string {
  if (/cafe\.naver\.com/.test(input)) return "naver_cafe";
  if (/instagram\.com/.test(input)) return "instagram";
  if (/blog\.naver\.com/.test(input)) return "naver_blog";
  if (/daangn\.com|karrot/.test(input)) return "daangn";
  return "unknown";
}

// 네이버 카페 글: 운영진이 허락한 "사장님이 직접 넘긴 글" 범위. 카페가 회원 전용이라 로그인 쿠키가 있어야 한다.
async function fetchNaverCafe(url: string): Promise<Fetched> {
  const m = /cafes\/(\d+)\/articles\/(\d+)/.exec(url) ?? /clubid=(\d+).*articleid=(\d+)/i.exec(url);
  if (!m) return null;
  const stored = await readState<NaverCookie>(NAVER_FILE).catch(() => null);
  const aut = stored?.NID_AUT ?? process.env.NAVER_NID_AUT;
  const ses = stored?.NID_SES ?? process.env.NAVER_NID_SES;
  if (!aut || !ses) return null;
  const res = await fetch(
    `https://apis.naver.com/cafe-web/cafe-articleapi/v2.1/cafes/${m[1]}/articles/${m[2]}?query=&useCafeId=true&requestFrom=A`,
    {
      headers: { "User-Agent": UA, Referer: "https://cafe.naver.com/", Cookie: `NID_AUT=${aut}; NID_SES=${ses}` },
      signal: AbortSignal.timeout(8000),
    },
  );
  const fresh = res.headers.getSetCookie().map((c) => /^NID_SES=([^;]+)/.exec(c)?.[1]).find(Boolean);
  if (fresh && fresh !== ses) await writeState(NAVER_FILE, { ...stored, NID_AUT: aut, NID_SES: fresh }).catch(() => {});
  if (!res.ok) return null;
  const article = (await res.json())?.result?.article;
  if (!article?.contentHtml) return null;
  return { text: `${article.subject ?? ""}\n\n${htmlToText(article.contentHtml)}`, images: cafeImages(article.contentHtml) };
}

// 인스타 공개 게시글: Meta 공식 oEmbed API(앱 토큰, "oEmbed Read" 기능 필요)의 임베드 HTML 안에 캡션이 들어 있다.
// 로그인 스크래핑·크롤러 흉내는 하지 않는다. 비공개 글·토큰 없음이면 null → "글 내용을 붙여넣어 주세요".
// 인스타 ①: 로그인 세션으로 게시글 하나를 연다 (2026-12-27 대표 결정).
// 사장님이 넘긴 링크 1개만, 하루 5회 제한 안에서. 목록·계정 수집은 하지 않는다.
// 세션은 스탭핑 공식 계정이 아닌 전용 계정의 sessionid 쿠키. 막히거나 만료되면 null → 붙여넣기 안내.
async function fetchInstagramWithSession(url: string): Promise<Fetched> {
  const sessionId = process.env.INSTAGRAM_SESSIONID;
  const code = shortcodeFrom(url);
  if (!sessionId || !code || !INSTAGRAM_POST.test(url)) return null;
  const res = await fetch(`https://www.instagram.com/api/v1/media/${mediaIdFromShortcode(code)}/info/`, {
    headers: {
      "User-Agent": UA,
      "X-IG-App-ID": "936619743392459", // 인스타 웹 앱이 보내는 값
      // 이 세 줄이 없으면 인스타가 '페이지 이동'으로 보고 JSON 대신 빈 앱 화면(HTML)을 준다.
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      Cookie: `sessionid=${sessionId}`,
    },
    redirect: "manual", // 세션 만료 시 로그인 화면으로 보내는 걸 따라가지 않는다
    signal: AbortSignal.timeout(8000),
  });
  // 로그인으로 보내거나(3xx)·거절(401/403)·JSON 대신 화면(HTML)이면 세션 문제. 404 등은 글 문제라 기록하지 않는다.
  const sessionBroken =
    [301, 302, 401, 403].includes(res.status) || (res.ok && !res.headers.get("content-type")?.includes("json"));
  if (sessionBroken) {
    console.warn(`[job-import] instagram session fetch ${res.status} (세션 만료면 INSTAGRAM_SESSIONID 교체)`);
    await writeState(IG_FILE, { session: sessionTag(sessionId), failedAt: new Date().toISOString() }).catch(() => {});
    return null;
  }
  if (!res.ok) return null;
  type Media = { image_versions2?: { candidates?: { url?: string }[] } };
  const item: (Media & { caption?: { text?: unknown }; carousel_media?: Media[] }) | undefined = (await res.json())?.items?.[0];
  const caption = item?.caption?.text;
  if (typeof caption !== "string" || !caption.trim()) return null;
  const images = (item?.carousel_media ?? [item ?? {}]).map((m) => m.image_versions2?.candidates?.[0]?.url ?? "").filter(Boolean);
  return { text: caption, images };
}

// 인스타 ②: Meta 공식 oEmbed (토큰이 있으면 먼저 쓴다).
async function fetchInstagram(url: string): Promise<Fetched> {
  const token = process.env.INSTAGRAM_OEMBED_TOKEN; // "앱ID|클라이언트토큰"
  const m = INSTAGRAM_POST.exec(url);
  if (!m) return null;
  if (!token) return fetchInstagramWithSession(url);
  const api = new URL("https://graph.facebook.com/v25.0/instagram_oembed");
  api.search = new URLSearchParams({ url: m[0] + "/", access_token: token, fields: "html" }).toString();
  const res = await fetch(api, { signal: AbortSignal.timeout(8000) });
  const html: unknown = res.ok ? (await res.json())?.html : null;
  const caption = typeof html === "string" ? captionFromEmbedHtml(html) : "";
  // oEmbed 는 사진을 주지 않는다. 세션으로 사진까지 받고, 안 되면 캡션만.
  return (await fetchInstagramWithSession(url).catch(() => null)) ?? (caption ? { text: caption, images: [] } : null);
}

// 링크면 가져오고, 글이면 그대로 쓴다. 어느 쪽이든 연락처는 먼저 지운다.
export async function readSource(input: string): Promise<SourceText | null> {
  const trimmed = input.trim();
  const url = /^https?:\/\/\S+$/.test(trimmed) ? trimmed : null;
  if (!url) return { source: "paste", text: scrubContacts(trimmed), images: [] };

  const source = detectSource(url);
  // ponytail: 카페·인스타만. 블로그·당근은 붙여넣기로 받는다.
  const fetcher = source === "naver_cafe" ? fetchNaverCafe : source === "instagram" ? fetchInstagram : null;
  const got = fetcher ? await fetcher(url).catch(() => null) : null;
  return got ? { source, text: scrubContacts(got.text), images: got.images } : null;
}

// 인스타 링크 불러오기가 지금 안 되는지 (사장님 화면 배너용).
export async function instagramLinkDown(): Promise<boolean> {
  const sessionId = process.env.INSTAGRAM_SESSIONID;
  if (!sessionId) return !process.env.INSTAGRAM_OEMBED_TOKEN;
  const status = await readState<{ session: string }>(IG_FILE).catch(() => null);
  return status?.session === sessionTag(sessionId);
}
