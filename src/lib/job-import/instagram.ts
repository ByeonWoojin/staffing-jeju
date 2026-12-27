// 인스타 링크 판별·oEmbed 임베드 HTML에서 캡션 꺼내기 (서버 전용 아님: 검사 스크립트에서도 씀)
import { htmlToText } from "../../../scripts/lib/parse-cafe-post.mjs";

export const INSTAGRAM_POST = /^https:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels)\/[\w-]+/;
const IG_BOILERPLATE = /^(View this post on Instagram|Instagram에서 이 게시물 보기|A post shared by .*|.*님의 공유 게시물)$/;

export function captionFromEmbedHtml(html: string): string {
  return htmlToText(html.replace(/<script[\s\S]*?<\/script>/g, ""))
    .split("\n")
    .filter((l: string) => !IG_BOILERPLATE.test(l))
    .join("\n");
}

// 게시글 코드(/p/XXXX) → 미디어 ID. 인스타 코드는 64진수(A-Z a-z 0-9 - _)다. 비공개 글 코드는 뒤에 더 붙어서 앞 11자만 쓴다.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function mediaIdFromShortcode(code: string): string {
  return [...code.slice(0, 11)].reduce((id, ch) => id * BigInt(64) + BigInt(B64.indexOf(ch)), BigInt(0)).toString();
}

export const shortcodeFrom = (url: string) => /\/(?:p|reel|reels)\/([\w-]+)/.exec(url)?.[1] ?? null;
