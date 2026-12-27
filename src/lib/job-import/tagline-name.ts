// 한 줄 소개의 게하 이름은 원문 문장에 그렇게 붙어 있을 때만 남긴다 (모델이 자주 앞뒤에 덧붙인다).
// 이름 앞 4자나 뒤 4자까지가 원문(공백 무시)에 있으면 원문 표현으로 본다.
export function stripAddedName(tagline: string, name: string, source: string) {
  const n = name.trim();
  if (!n || !tagline.includes(n)) return tagline;
  // 공백·따옴표·문장부호는 빼고 비교한다 ("술집 '주택가'" = "술집 주택가").
  const squash = (x: string) => x.replace(/[\s'"‘’“”「」『』,.!?·|:~\-]/g, "");
  const t = squash(tagline), nn = squash(n), src = squash(source);
  const i = t.indexOf(nn), end = i + nn.length;
  const quoted = (i > 0 && src.includes(t.slice(Math.max(0, i - 4), end))) || (end < t.length && src.includes(t.slice(i, end + 4)));
  if (quoted) return tagline;
  return tagline.replace(n, "").replace(/^[\s,·|:\-]+|[\s,·|:\-]+$/g, "").replace(/\s+,/g, ",").replace(/\s{2,}/g, " ");
}
