// 사장님이 홈에 들어올 때 띄우는 할 일 팝업. 급한 순서로 최대 3개.
// 순수 함수라 서버·검사 스크립트 어디서든 돌린다 (scripts/owner-alerts.check.mjs).
import type { Application, JobPost } from "@/types/database";

export type OwnerAlertKind = "auto-closed" | "closing-soon" | "new-applicants" | "pending-reply" | "recruit-full" | "no-open-post";
export type OwnerAlertAction = { type: "link"; href: string } | { type: "bump" | "close" | "reopen"; jobPostId: string };
export type OwnerAlert = {
  kind: OwnerAlertKind;
  // 내용이 바뀌면 같은 날에도 다시 뜨도록 키에 숫자·시각을 넣는다.
  key: string;
  title: string;
  description: string;
  actionLabel: string;
  action: OwnerAlertAction;
};

const DAY = 24 * 60 * 60 * 1000;
const AUTO_CLOSE_DAYS = 30; // supabase/migrations/022
const CLOSING_SOON_DAYS = 3;
const PENDING_REPLY_DAYS = 3;
const MAX_ALERTS = 3;

const lastActivity = (p: JobPost) => new Date(p.bumped_at ?? p.created_at).getTime();

export function getOwnerAlerts(jobPost: JobPost | null, applications: Application[], now = Date.now()): OwnerAlert[] {
  if (!jobPost) {
    return [{
      kind: "no-open-post",
      key: "no-open-post",
      title: "새 시즌 스탭을 구하시나요?",
      description: "다른 곳에 올렸던 글을 붙여 넣으면 AI가 스탭핑 공고로 정리해드려요.",
      actionLabel: "모집글 올리기",
      action: { type: "link", href: "/onboarding/owner/job-post" },
    }];
  }

  const alerts: OwnerAlert[] = [];
  const closeAt = lastActivity(jobPost) + AUTO_CLOSE_DAYS * DAY;

  if (jobPost.status === "closed") {
    const closedAt = new Date(jobPost.updated_at).getTime();
    // 마지막 활동에서 30일이 지난 뒤 닫혔으면 자동 마감으로 본다. 사흘 동안만 알린다.
    if (closedAt >= closeAt && now - closedAt < CLOSING_SOON_DAYS * DAY) {
      alerts.push({
        kind: "auto-closed",
        key: `auto-closed:${jobPost.id}:${jobPost.updated_at}`,
        title: "모집글이 자동으로 마감됐어요",
        description: "30일 동안 끌어올리지 않아서 마감됐어요. 아직 스탭을 구하고 있다면 다시 열어 주세요.",
        actionLabel: "다시 열기",
        action: { type: "reopen", jobPostId: jobPost.id },
      });
    } else {
      alerts.push({
        kind: "no-open-post",
        key: `no-open-post:${jobPost.id}`,
        title: "새 시즌 스탭을 구하시나요?",
        description: "마감한 모집글을 다시 열면 지금 조건 그대로 스탭을 모집할 수 있어요.",
        actionLabel: "모집 다시 열기",
        action: { type: "reopen", jobPostId: jobPost.id },
      });
    }
  }

  if (jobPost.status === "open") {
    const daysLeft = Math.ceil((closeAt - now) / DAY);
    if (daysLeft <= CLOSING_SOON_DAYS) {
      alerts.push({
        kind: "closing-soon",
        key: `closing-soon:${jobPost.id}:${jobPost.bumped_at}`,
        title: daysLeft <= 1 ? "모집글이 내일 자동으로 마감돼요" : `모집글이 ${daysLeft}일 뒤 자동으로 마감돼요`,
        description: "끌어올리면 목록 위로 올라가고, 마감일도 오늘부터 30일 뒤로 늘어나요.",
        actionLabel: "끌어올리기",
        action: { type: "bump", jobPostId: jobPost.id },
      });
    }
  }

  const live = applications.filter((a) => a.recruitment_cycle === jobPost.recruitment_cycle && a.status !== "canceled");
  const fresh = live.filter((a) => a.status === "submitted");
  if (fresh.length > 0) {
    const latest = fresh.reduce((m, a) => (a.created_at > m ? a.created_at : m), "");
    alerts.push({
      kind: "new-applicants",
      key: `new-applicants:${fresh.length}:${latest}`,
      title: `새 지원자가 ${fresh.length}명 있어요`,
      description: "아직 확인하지 않은 지원서예요. 빨리 확인할수록 좋은 스탭을 놓치지 않아요.",
      actionLabel: "지원자 보기",
      action: { type: "link", href: "/owner/applications" },
    });
  }

  const waiting = live.filter((a) => a.status === "viewed" && now - new Date(a.updated_at).getTime() >= PENDING_REPLY_DAYS * DAY);
  if (waiting.length > 0) {
    alerts.push({
      kind: "pending-reply",
      key: `pending-reply:${waiting.length}`,
      title: `답을 기다리는 지원자가 ${waiting.length}명 있어요`,
      description: "지원서를 열어 본 지 3일이 지났어요. 합격이나 불합격을 알려 주면 지원자가 다음 일정을 정할 수 있어요.",
      actionLabel: "지원자 보기",
      action: { type: "link", href: "/owner/applications" },
    });
  }

  const accepted = live.filter((a) => a.status === "accepted").length;
  if (jobPost.status === "open" && jobPost.recruit_count > 0 && accepted >= jobPost.recruit_count) {
    alerts.push({
      kind: "recruit-full",
      key: `recruit-full:${jobPost.id}:${accepted}`,
      title: "모집 인원이 다 찼어요",
      description: `합격자가 ${accepted}명으로 모집 인원만큼 찼어요. 마감하면 더 이상 지원을 받지 않아요.`,
      actionLabel: "모집 마감하기",
      action: { type: "close", jobPostId: jobPost.id },
    });
  }

  return alerts.slice(0, MAX_ALERTS);
}
