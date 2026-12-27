// node --env-file=.env.local scripts/fetch-cafe-article.mjs <카페 글 링크> [출력.txt]
// 사장님이 넘긴 카페 글 링크 하나만 가져와 변환기 입력(출처 + 제목 + 본문)으로 만든다. 목록 수집은 하지 않는다.
// 쿠키는 .crawl/cookie.json(갱신본) → 환경변수 순서로 쓴다. 최신 갱신본은 `node scripts/cookie-state.mjs pull`.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { htmlToText, extractImages, scrubContacts } from "./lib/parse-cafe-post.mjs";

const [url, outPath] = process.argv.slice(2);
const m = /cafes\/(\d+)\/articles\/(\d+)/.exec(url ?? "") ?? /clubid=(\d+).*articleid=(\d+)/i.exec(url ?? "");
if (!m) throw new Error("카페 글 링크 형식이 아닙니다. 예: https://cafe.naver.com/f-e/cafes/<카페ID>/articles/<글번호>");
const [, cafeId, articleId] = m;

const stored = existsSync(".crawl/cookie.json") ? JSON.parse(readFileSync(".crawl/cookie.json", "utf8")) : null;
const aut = stored?.NID_AUT ?? process.env.NAVER_NID_AUT;
const ses = stored?.NID_SES ?? process.env.NAVER_NID_SES;
if (!aut || !ses) throw new Error("네이버 쿠키가 없습니다.");

const res = await fetch(`https://apis.naver.com/cafe-web/cafe-articleapi/v2.1/cafes/${cafeId}/articles/${articleId}?query=&useCafeId=true&requestFrom=A`, {
  headers: {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124 Safari/537.36",
    Referer: "https://cafe.naver.com/",
    Cookie: `NID_AUT=${aut}; NID_SES=${ses}`,
  },
});
const d = await res.json();
if (d.result?.errorCode === "0004") throw new Error("로그인 쿠키가 만료됐습니다.");
const a = d.result?.article;
if (!a?.contentHtml) throw new Error(`글을 가져오지 못했습니다: ${JSON.stringify(d.result?.errorCode ?? d).slice(0, 200)}`);

const text = scrubContacts(htmlToText(a.contentHtml));
const images = extractImages(a.contentHtml);
const input = `출처: naver_cafe\n\n${a.subject}\n\n${text}`;
// memberKey 는 "본인 글만" 확인에 쓴다 (사장님 계정에 연결된 회원키와 비교).
console.log(JSON.stringify({ articleId, subject: a.subject, writer: a.writer?.nick, memberKey: a.writer?.memberKey, chars: text.length, images: images.length }));
if (outPath) writeFileSync(outPath, input);
else console.log(input);
