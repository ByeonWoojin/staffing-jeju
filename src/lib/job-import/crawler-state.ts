// 비공개 버킷 crawler-state 의 작은 JSON 저장본. 크롤러(scripts/cookie-state.mjs)와 같은 곳을 쓴다.
import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const BUCKET = "crawler-state";

export async function readState<T>(file: string): Promise<T | null> {
  const { data } = await createSupabaseAdminClient().storage.from(BUCKET).download(file);
  if (!data) return null;
  try {
    return JSON.parse(await data.text()) as T;
  } catch {
    return null;
  }
}

export async function writeState(file: string, value: unknown) {
  const storage = createSupabaseAdminClient().storage;
  const put = () =>
    storage.from(BUCKET).upload(file, JSON.stringify(value), { contentType: "application/json", upsert: true });
  const first = await put();
  if (!first.error) return;
  // 버킷이 아직 없으면(로컬 등) 만들고 한 번 더.
  await storage.createBucket(BUCKET, { public: false });
  const second = await put();
  if (second.error) throw second.error;
}
