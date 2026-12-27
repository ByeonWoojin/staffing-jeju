import { notFound } from "next/navigation";
import { OwnerLayout } from "@/components/layout/OwnerLayout";
import { getCurrentOwner, getOwnerGuesthouse, getOwnerJobPostById } from "@/lib/owner-supabase-data";
import { JobPostImportFlow } from "@/components/owner/JobPostImportFlow";
import { getImportRemaining } from "@/app/onboarding/owner/job-post/import-actions";
import { fromJobPost } from "@/lib/job-import/standard";
import { instagramLinkDown } from "@/lib/job-import/source";

interface EditJobPageProps {
  params: Promise<{ id: string }>;
}

export const dynamic = "force-dynamic";

export default async function EditJobPage({ params }: EditJobPageProps) {
  const { id } = await params;

  const owner = await getCurrentOwner();
  const jobPost = await getOwnerJobPostById(owner.id, id);

  if (!jobPost) {
    notFound();
  }

  // 새 양식 글은 올릴 때와 같은 확인 화면에서 바로 고친다 (날짜만 바꾸는 것도 여기서).
  // 예전 양식 글은 링크 붙여넣기부터 해서 같은 글을 새 양식으로 바꾼다. 한 번 바꾸면 다음부터는 위 경로로 온다.
  const standard = fromJobPost(jobPost);
  const [gh, remaining, instagramDown] = await Promise.all([
    getOwnerGuesthouse(owner.id),
    standard ? 0 : getImportRemaining(),
    standard ? false : instagramLinkDown(),
  ]);
  return (
    <OwnerLayout>
      <JobPostImportFlow
        guesthouse={{ name: gh?.name ?? "", region: gh?.region ?? "" }}
        initialRemaining={remaining}
        instagramDown={instagramDown}
        edit={{ jobPostId: jobPost.id, ...standard }}
      />
    </OwnerLayout>
  );
}
