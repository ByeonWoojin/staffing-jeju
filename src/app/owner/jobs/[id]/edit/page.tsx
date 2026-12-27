import { notFound } from "next/navigation";
import { OwnerLayout } from "@/components/layout/OwnerLayout";
import { JobPostForm } from "@/components/owner";
import { JobPostPhotoManager } from "@/components/owner/JobPostPhotoManager";
import {
  getCurrentOwner,
  getJobPostPhotoPublicUrl,
  getJobPostPhotos,
  getOwnerGuesthouse,
  getOwnerJobPostById,
} from "@/lib/owner-supabase-data";
import { PageHeader } from "@/components/ui";
import { JobPostImportFlow } from "@/components/owner/JobPostImportFlow";
import { fromJobPost } from "@/lib/job-import/standard";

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

  // 새 양식으로 올린 글은 올릴 때와 같은 확인 화면으로 고친다 (자리 묶음 포함). 예전 글은 기존 폼.
  const standard = fromJobPost(jobPost);
  if (standard) {
    const gh = await getOwnerGuesthouse(owner.id);
    return (
      <OwnerLayout>
        <JobPostImportFlow
          guesthouse={{ name: gh?.name ?? "", region: gh?.region ?? "" }}
          initialRemaining={0}
          edit={{ jobPostId: jobPost.id, ...standard }}
        />
      </OwnerLayout>
    );
  }

  const photos = await getJobPostPhotos(jobPost.id);
  const photosWithUrls = photos.map((photo) => ({
    ...photo,
    publicUrl: getJobPostPhotoPublicUrl(photo.photo_path),
  }));
  const photoManagerKey = photos
    .map((photo) => `${photo.id}:${photo.sort_order}`)
    .join("|");

  return (
    <OwnerLayout>
      <PageHeader
        title="모집글 수정"
        description="모집 조건을 수정하면 지원자에게 안내가 필요할 수 있습니다."
      />
      <JobPostForm
        mode="edit"
        initialData={jobPost}
        photoManager={
          <JobPostPhotoManager
            key={photoManagerKey}
            jobPostId={jobPost.id}
            photos={photosWithUrls}
          />
        }
      />
    </OwnerLayout>
  );
}
