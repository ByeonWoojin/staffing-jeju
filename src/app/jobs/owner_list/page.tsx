import { redirect } from "next/navigation";
import { buildFilterQuery } from "@/lib/jobs/filter-query";

// 예전 전체보기 주소. 목록이 /jobs 하나로 합쳐져 걸려 있던 필터·페이지를 그대로 넘긴다.
export default async function OwnerListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const page = typeof params.page === "string" && params.page !== "1" ? params.page : null;
  const query = buildFilterQuery(params);
  redirect(`/jobs${page ? `${query ? `${query}&` : "?"}page=${page}` : query}`);
}
