import { isAsapWorkStartDate } from "@/lib/job-post-date-validation";
import { EMPTY_POST, scheduleText } from "@/lib/job-import/standard";
import type { JobPost } from "@/types/database";

/** 근무/휴무 한 줄. 표준 양식은 "3일 근무 · 3일 휴무"(순환)·"한 달 N일", 예전 공고는 주 단위, 자리가 여럿이면 안내만. */
export function getWorkScheduleSummary(jobPost: JobPost): string {
  if ((jobPost.roles?.length ?? 0) > 1) return "자리마다 달라요";
  if (jobPost.schedule_type) {
    return [
      scheduleText({
        ...EMPTY_POST,
        schedule_type: jobPost.schedule_type,
        work_days: jobPost.work_days_per_week,
        off_days: jobPost.off_days_per_week,
        monthly_work_days: jobPost.monthly_work_days ?? null,
      }),
      jobPost.schedule_flexible ? "조율 가능" : "",
    ].filter(Boolean).join(" · ");
  }
  return `주 ${jobPost.work_days_per_week}일 근무 · 주 ${jobPost.off_days_per_week}일 휴무`;
}

export function formatDate(dateString: string): string {
  if (isAsapWorkStartDate(dateString)) return "바로 입도";

  const date = new Date(dateString);
  return date.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function formatDateTime(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));

  if (diffHours < 1) return "방금 전";
  if (diffHours < 24) return `${diffHours}시간 전`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}일 전`;

  return formatDate(dateString);
}
