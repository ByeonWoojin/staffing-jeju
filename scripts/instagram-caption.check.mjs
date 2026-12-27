// node --experimental-strip-types scripts/instagram-caption.check.mjs
import assert from "node:assert";
const { INSTAGRAM_POST, captionFromEmbedHtml } = await import("../src/lib/job-import/instagram.ts");
for (const ok of ["https://www.instagram.com/p/AbC_12-x/", "https://instagram.com/reel/XyZ123/?igsh=1", "https://www.instagram.com/jeju.gh/p/AbC123/"])
  assert.ok(INSTAGRAM_POST.test(ok), ok);
for (const bad of ["https://www.instagram.com/jeju.gh/", "https://evil.com/instagram.com/p/x", "http://www.instagram.com/p/x"])
  assert.ok(!INSTAGRAM_POST.test(bad), bad);
const html = `<blockquote class="instagram-media"><div><a href="x">View this post on Instagram</a></div><p><a href="x">[애월 게하] 스탭 모집<br>3일 근무 2일 휴무</a></p><p>A post shared by 바다게하 (@sea_gh)</p></blockquote><script async src="//www.instagram.com/embed.js"></script>`;
assert.equal(captionFromEmbedHtml(html), "[애월 게하] 스탭 모집\n3일 근무 2일 휴무");
console.log("ok");
const { mediaIdFromShortcode, shortcodeFrom } = await import("../src/lib/job-import/instagram.ts");
assert.equal(mediaIdFromShortcode("B"), "1");
assert.equal(mediaIdFromShortcode("BA"), "64");
assert.equal(mediaIdFromShortcode("_-"), String(63 * 64 + 62));
assert.equal(mediaIdFromShortcode("AbCdEfGhIjKxyz"), mediaIdFromShortcode("AbCdEfGhIjK")); // 비공개 글 꼬리 무시
assert.equal(shortcodeFrom("https://www.instagram.com/reel/XyZ123/?igsh=1"), "XyZ123");
console.log("ok id");
