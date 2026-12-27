import { instagramLinkDown } from "@/lib/job-import/source";
import { redirect } from "next/navigation";
import {
  getCurrentAuthUser,
  getPostLoginDestination,
} from "@/lib/auth/onboarding";
import { getImportRemaining } from "@/app/onboarding/owner/job-post/import-actions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  appendRedirectParam,
  AUTH_REDIRECT_PARAM,
  getSafeInternalRedirectPath,
} from "@/lib/auth/redirect";
import { AnalyticsEventTracker } from "@/components/analytics/AnalyticsEventTracker";
import { RoleCoachmarkController } from "@/components/onboarding/RoleCoachmarkController";
import { JobPostImportFlow } from "@/components/owner/JobPostImportFlow";
import { ANALYTICS_EVENTS } from "@/lib/analytics/events";

export const dynamic = "force-dynamic";

type OwnerJobPostOnboardingPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function getSearchParamValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

async function getOwnerGuesthouse(ownerId: string) {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("guesthouses")
    .select("id, name, region")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  return data as { id: string; name: string; region: string } | null;
}

export default async function OwnerJobPostOnboardingPage({
  searchParams,
}: OwnerJobPostOnboardingPageProps) {
  const resolvedSearchParams = await searchParams;
  const redirectPath = getSafeInternalRedirectPath(
    getSearchParamValue(resolvedSearchParams[AUTH_REDIRECT_PARAM]),
  );
  const user = await getCurrentAuthUser();
  if (!user) {
    redirect("/");
  }

  const destination = await getPostLoginDestination(user.id);
  if (destination !== "/onboarding/owner/job-post") {
    redirect(
      destination === "/owner" && redirectPath
        ? redirectPath
        : appendRedirectParam(destination, redirectPath),
    );
  }

  const [guesthouse, remaining, instagramDown] = await Promise.all([
    getOwnerGuesthouse(user.id),
    getImportRemaining(),
    instagramLinkDown(),
  ]);
  if (!guesthouse) redirect("/onboarding/owner/guesthouse");
  const guesthouseId = guesthouse.id;

  return (
    <main className="min-h-screen bg-surface">
      <RoleCoachmarkController role="owner" />
      {guesthouseId && (
        <AnalyticsEventTracker
          eventName={ANALYTICS_EVENTS.JOB_POST_START}
          properties={{
            guesthouse_id: guesthouseId,
            user_role: "owner",
          }}
        />
      )}
      <div className="page-container py-8 md:py-10">
        <JobPostImportFlow
          guesthouse={{ name: guesthouse.name, region: guesthouse.region }}
          initialRemaining={remaining}
          redirectPath={redirectPath}
          instagramDown={instagramDown}
        />
      </div>
    </main>
  );
}
