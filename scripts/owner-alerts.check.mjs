// node --experimental-strip-types scripts/owner-alerts.check.mjs
import assert from "node:assert/strict";
import { getOwnerAlerts } from "../src/lib/owner-alerts.ts";

const DAY = 864e5, now = Date.parse("2027-01-10T00:00:00Z");
const iso = (daysAgo) => new Date(now - daysAgo * DAY).toISOString();
const post = (o = {}) => ({ id: "p", status: "open", recruit_count: 2, recruitment_cycle: 1, bumped_at: iso(1), created_at: iso(40), updated_at: iso(1), ...o });
const app = (status, daysAgo = 0, o = {}) => ({ status, recruitment_cycle: 1, created_at: iso(daysAgo), updated_at: iso(daysAgo), ...o });
const kinds = (p, a = []) => getOwnerAlerts(p, a, now).map((x) => x.kind);

assert.deepEqual(kinds(null), ["no-open-post"]);
assert.deepEqual(kinds(post()), []);
assert.deepEqual(kinds(post({ bumped_at: iso(28) })), ["closing-soon"]);
assert.deepEqual(kinds(post({ status: "closed", bumped_at: iso(31), updated_at: iso(0.5) })), ["auto-closed"]);
assert.deepEqual(kinds(post({ status: "closed", bumped_at: iso(10), updated_at: iso(2) })), ["no-open-post"]); // 직접 마감
assert.deepEqual(kinds(post({ status: "closed", bumped_at: iso(40), updated_at: iso(5) })), ["no-open-post"]); // 자동 마감 알림은 사흘만
assert.deepEqual(kinds(post(), [app("submitted"), app("viewed", 4), app("viewed", 1)]), ["new-applicants", "pending-reply"]);
assert.deepEqual(kinds(post(), [app("accepted"), app("accepted"), app("canceled")]), ["recruit-full"]);
assert.deepEqual(kinds(post(), [app("submitted", 0, { recruitment_cycle: 0 })]), []); // 지난 회차 지원자는 빼기
assert.equal(getOwnerAlerts(post({ bumped_at: iso(29.5) }), [], now)[0].title, "모집글이 내일 자동으로 마감돼요");
// 최대 3개, 급한 순서
assert.deepEqual(kinds(post({ bumped_at: iso(28) }), [app("submitted"), app("viewed", 5), app("accepted"), app("accepted")]), ["closing-soon", "new-applicants", "pending-reply"]);
console.log("owner-alerts ok");
