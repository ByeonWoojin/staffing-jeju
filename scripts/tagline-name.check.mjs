// node --experimental-strip-types scripts/tagline-name.check.mjs
import assert from "node:assert";
const { stripAddedName: f } = await import("../src/lib/job-import/tagline-name.ts");
// 원문 문장에 이름이 그렇게 붙어 있으면 남긴다
assert.equal(f("청춘연가 앞마당에 펼쳐진 제주, 애월바다", "청춘연가", "청춘연가 앞마당에 펼쳐진 제주, 애월바다"), "청춘연가 앞마당에 펼쳐진 제주, 애월바다");
assert.equal(f("곽지 감성 술집 주택가, 독채 숙소", "주택가", "오픈하는 곽지 감성 술집 ‘주택가’에서"), "곽지 감성 술집 주택가, 독채 숙소");
// 모델이 앞뒤에 덧붙인 이름은 지운다
assert.equal(f("옥상에서 애월바다가 한눈에, 노을맛집 호스타", "호스타", "옥상에서 애월바다를 볼수 있어요! 진짜 노을맛집이에요. 호스타는 애월에"), "옥상에서 애월바다가 한눈에, 노을맛집");
assert.equal(f("빵가네, 한라산 뷰 아래 한 달살이", "빵가네", "빵가네는 일하러 오는 곳이 아니라 한라산 뷰 아래"), "한라산 뷰 아래 한 달살이");
assert.equal(f("바다 앞 게하", "", "x"), "바다 앞 게하");
console.log("tagline-name ok");
