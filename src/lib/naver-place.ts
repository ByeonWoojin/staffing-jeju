// 네이버지도 링크 → 장소 이름·주소·지역.
// 공개 장소 페이지(로그인 불필요)를 읽는다. 공식 API 가 아니라 페이지 구조가 바뀌면 null 을 돌려주고,
// 화면은 직접 입력으로 넘어간다. 사장님이 링크를 넣을 때 그 장소 한 곳만 조회한다.
import type { JEJU_REGION_OPTIONS } from "@/lib/labels";

export type NaverPlace = {
  placeId: string;
  name: string;
  address: string;
  region: (typeof JEJU_REGION_OPTIONS)[number];
  mapUrl: string;
};

const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
// 서버가 임의 주소로 요청하지 않도록 네이버 지도 도메인만 허용한다.
const ALLOWED_HOSTS = /^(naver\.me|(m\.)?map\.naver\.com|(m\.|pcmap\.)?place\.naver\.com|m\.store\.naver\.com)$/;

const REGION_BY_TOWN: Record<string, NaverPlace["region"]> = {
  애월: "애월", 한림: "한림", 조천: "조천", 구좌: "구좌", 성산: "성산", 표선: "표선",
  남원: "남원", 대정: "대정", 중문: "중문", 색달: "중문", 대포: "중문", 하원: "중문", 회수: "중문",
};

export function regionFromAddress(addr: string): NaverPlace["region"] {
  for (const [town, region] of Object.entries(REGION_BY_TOWN)) {
    if (addr.includes(`${town}읍`) || addr.includes(`${town}면`) || addr.includes(`${town}동`)) return region;
  }
  if (addr.includes("서귀포시")) return "서귀포시";
  if (addr.includes("제주시")) return "제주시";
  return "기타";
}

// map.naver.com/p/entry/place/123 · m.place.naver.com/accommodation/123/home · ...?id=123
export function placeIdFrom(url: string) {
  return (
    /naver\.com\/(?:p\/entry\/)?[a-z]+\/(\d{5,})/.exec(url)?.[1] ??
    /[?&]id=(\d{5,})/.exec(url)?.[1] ??
    null
  );
}

function isAllowed(raw: string) {
  try {
    const url = new URL(raw);
    return /^https?:$/.test(url.protocol) && ALLOWED_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}

export async function resolveNaverPlace(link: string): Promise<NaverPlace | null> {
  const raw = link.trim().match(/https?:\/\/\S+/)?.[0];
  if (!raw || !isAllowed(raw)) return null;

  let id = placeIdFrom(raw);
  if (!id) {
    // 짧은 링크(naver.me)는 리다이렉트를 따라가 장소 번호를 찾는다. 최종 주소도 네이버여야 한다.
    const res = await fetch(raw, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(5000) });
    if (!isAllowed(res.url)) return null;
    id = placeIdFrom(res.url);
  }
  if (!id) return null;

  const res = await fetch(`https://m.place.naver.com/place/${id}/home`, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const html = await res.text();
  const start = html.indexOf(`"PlaceDetailBase:${id}"`);
  if (start < 0) return null;
  const base = html.slice(start, start + 20000);
  const pick = (key: string) => new RegExp(`"${key}":"([^"]*)"`).exec(base)?.[1] ?? "";
  const name = pick("name");
  const road = pick("roadAddress");
  const jibun = pick("address");
  const address = road || jibun;
  if (!name || !address) return null;

  return {
    placeId: id,
    name,
    address,
    region: regionFromAddress(`${road} ${jibun}`),
    mapUrl: `https://map.naver.com/p/entry/place/${id}`,
  };
}
