// node scripts/scrub-contacts.check.mjs
import assert from "node:assert/strict";
import { scrubContacts } from "./lib/parse-cafe-post.mjs";

// 한 줄 글에 번호가 있어도 나머지 내용은 남는다
const one = scrubContacts("스탭 구해요! 3일 근무 2일 휴무. 연락 010-1234-5678 최소 1개월");
assert.ok(one.includes("3일 근무") && one.includes("최소 1개월") && !one.includes("5678"));
assert.ok(!scrubContacts("카톡 아이디: abc123 로 연락").includes("abc123"));
assert.ok(!scrubContacts("숙식 제공\n010 1234 5678").includes("1234"));
console.log("scrub-contacts ok");
