import type { Metadata } from "next";
import Link from "next/link";
import { GoogleLoginCtaButton } from "@/components/auth/GoogleLoginCtaButton";
import { getCurrentAuthUser, getProfileById } from "@/lib/auth/onboarding";
import { getPublicJobs } from "@/lib/public-job-data";
import { AnalyticsEventTracker } from "@/components/analytics/AnalyticsEventTracker";
import { JobCard } from "@/components/jobs/JobCard";
import { JobsFilterBar } from "@/components/jobs/JobsFilterBar";
import { JobsPagination } from "@/components/jobs/JobsPagination";
import { AppHeader } from "@/components/layout/AppHeader";
import { RoleCoachmarkController } from "@/components/onboarding/RoleCoachmarkController";
import { EmptyState } from "@/components/ui";
import { COACHMARK_TARGETS } from "@/lib/onboarding/coachmark-config";
import { ANALYTICS_EVENTS } from "@/lib/analytics/events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "제주 게스트하우스 스탭 모집글 찾기",
  description:
    "제주 게스트하우스 스탭 모집글을 스탭핑에서 확인해 보세요. 지역, 입도 가능일, 근무 조건을 기준으로 공고를 탐색할 수 있습니다. 관심 모집글을 저장하고 원하는 게스트하우스에 지원할 수 있습니다.",
  alternates: {
    canonical: "/jobs",
  },
  openGraph: {
    title: "제주 게스트하우스 스탭 모집글 찾기 | 스탭핑",
    description:
      "제주 지역과 입도 가능일, 근무 조건을 비교해 자신에게 맞는 게스트하우스 모집글을 찾아보세요.",
    url: "/jobs",
    images: [
      {
        url: "/images/og/staffing-og.png",
        alt: "스탭핑 제주 게스트하우스 스탭 모집글 목록",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "제주 게스트하우스 스탭 모집글 찾기 | 스탭핑",
    description:
      "제주 게스트하우스 모집글을 지역과 근무 조건별로 찾아볼 수 있습니다.",
    images: ["/images/og/staffing-og.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function PublicJobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedSearchParams = await searchParams;
  // 카페 공고가 빠져 섹션이 하나뿐이다. 캐러셀·전체보기 대신 격자로 바로 보여주고 20개씩 페이지를 넘긴다.
  const [{ jobs, filters, pagination }, user] = await Promise.all([
    getPublicJobs(resolvedSearchParams),
    getCurrentAuthUser(),
  ]);
  const viewerProfile = user ? await getProfileById(user.id) : null;
  const viewerRole = viewerProfile?.role === "staff" ? "staff" : null;
  const showOwnerCta = !user || viewerProfile?.role === "owner";

  return (
    <main className="min-h-screen bg-neutral-50">
      <RoleCoachmarkController role={viewerRole} />
      <AnalyticsEventTracker
        eventName={ANALYTICS_EVENTS.JOB_LIST_VIEW}
        properties={{ result_count: pagination.totalCount }}
      />
      <AppHeader isAuthenticated={Boolean(user)} />

      <section className="bg-neutral-0">
        <div className="mx-auto w-full max-w-7xl px-4 py-5 text-center md:px-6 md:py-6">
          <div className="mx-auto max-w-xl">
            <h1 className="text-h2 text-neutral-900">
              제주 게스트하우스 스탭 모집
            </h1>
            <p className="mt-1.5 text-body-sm text-neutral-500">
              제주에서 머물며 일할 게스트하우스를 찾아보세요.
              <br />
              모든 공고는 스탭핑에서 바로 지원돼요.
            </p>
          </div>
        </div>
      </section>

      <JobsFilterBar filters={filters} />

      <section className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-5 md:px-6 md:py-6">
        <h2 className="text-title text-neutral-900">
          모집 중인 공고 <span className="text-primary-600">{pagination.totalCount}</span>개
        </h2>
        {jobs.length === 0 ? (
          <EmptyState
            className="mt-2"
            title="현재 조건에 맞는 모집 공고가 없습니다."
            description="필터를 조정하거나 나중에 다시 확인해주세요."
          />
        ) : (
          <div className="grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {jobs.map((job, index) => (
              <JobCard
                key={job.jobPost.id}
                job={job}
                coachmarkTarget={index === 0 ? COACHMARK_TARGETS.staffJobCard : undefined}
              />
            ))}
          </div>
        )}

        <JobsPagination pagination={pagination} searchParams={resolvedSearchParams} basePath="/jobs" />

        {showOwnerCta && <OwnerPostCta loggedIn={Boolean(user)} />}
      </section>
    </main>
  );
}

// 공고가 적은 지금은 목록을 늘리는 게 먼저다. 목록 끝에서 사장님을 AI 불러오기로 보낸다.
function OwnerPostCta({ loggedIn }: { loggedIn: boolean }) {
  const href = "/onboarding/owner/job-post";
  return (
    <div className="mt-6 flex flex-col items-start gap-4 rounded-xl border border-primary-100 bg-primary-50 p-5 sm:flex-row sm:items-center sm:justify-between md:p-6">
      <div>
        <p className="text-title text-neutral-900">게스트하우스 사장님이신가요?</p>
        <p className="mt-1 text-body-sm text-neutral-600">
          다른 곳에 올린 모집글을 붙여 넣으면 AI가 1분 만에 스탭핑 공고로 정리해드려요.
        </p>
      </div>
      {loggedIn ? (
        <Link
          href={href}
          className="inline-flex h-11 shrink-0 items-center justify-center rounded-md bg-primary-500 px-5 text-body-sm font-semibold text-neutral-0 transition-colors hover:bg-primary-600 focus-ring"
        >
          모집글 올리기
        </Link>
      ) : (
        <GoogleLoginCtaButton className="shrink-0" ctaLocation="jobs_owner_cta" entryRole="owner" redirectPath={href}>
          사장님으로 시작하기
        </GoogleLoginCtaButton>
      )}
    </div>
  );
}
