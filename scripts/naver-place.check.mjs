// node scripts/naver-place.check.mjs [--live] — 네이버지도 링크 해석 체크. --live 는 실제 네이버에 요청한다.
import assert from "node:assert/strict";
import { placeIdFrom, regionFromAddress, resolveNaverPlace } from "../src/lib/naver-place.ts";

assert.equal(placeIdFrom("https://map.naver.com/p/entry/place/2088418664?placePath=/home"), "2088418664");
assert.equal(placeIdFrom("https://m.place.naver.com/accommodation/1174651592/home"), "1174651592");
assert.equal(placeIdFrom("https://m.store.naver.com/accommodations/detail?id=1174651592"), "1174651592");
assert.equal(placeIdFrom("http://naver.me/5YkhEwGz"), null);
assert.equal(regionFromAddress("제주 제주시 애월읍 애월로 33"), "애월");
assert.equal(regionFromAddress("제주 서귀포시 색달동 2950"), "중문");
assert.equal(regionFromAddress("제주 서귀포시 안덕면 사계리"), "서귀포시");
assert.equal(regionFromAddress("제주 제주시 중앙로12길 35"), "제주시");
assert.equal(await resolveNaverPlace("https://evil.example.com/place/123456"), null); // 네이버 외 주소는 요청하지 않음

if (process.argv.includes("--live")) {
  const p = await resolveNaverPlace("공유 링크 http://naver.me/5YkhEwGz 입니다");
  assert.equal(p?.region, "구좌");
  console.log(p);
}
console.log("ok");
