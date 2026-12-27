"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { bumpRecruitment, closeRecruitment, reopenRecruitment } from "@/app/owner/jobs/actions";
import { Button } from "@/components/ui";
import type { OwnerAlert } from "@/lib/owner-alerts";
import { getTodayDateStringInKorea } from "@/lib/job-post-date-validation";

// 오늘 닫은 알림 키. 날짜가 바뀌거나 내용(키)이 바뀌면 다시 뜬다.
const storageKey = () => `owner-alerts:${getTodayDateStringInKorea()}`;
const readSeen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(storageKey()) ?? "[]");
  } catch {
    return [];
  }
};
const markSeen = (key: string) => {
  try {
    localStorage.setItem(storageKey(), JSON.stringify([...new Set([...readSeen(), key])]));
  } catch {}
};

export function OwnerAlertPopup({ alerts }: { alerts: OwnerAlert[] }) {
  const router = useRouter();
  const titleId = useId();
  const [queue, setQueue] = useState<OwnerAlert[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const seen = new Set(readSeen());
    // 버튼으로 처리하고 새로고침되면 새 데이터로 갈아 끼운다 (빈 목록이면 닫힘).
    const next = alerts.filter((a) => !seen.has(a.key));
    // 처음 들어온 사장님에겐 안내 코치마크가 먼저 뜬다. 그 창이 닫힐 때까지 기다린다.
    const timer = window.setInterval(() => {
      if (document.querySelector('[role="dialog"]')) return;
      window.clearInterval(timer);
      setQueue(next);
    }, 400);
    return () => window.clearInterval(timer);
  }, [alerts]);

  const current = queue[0];
  const total = alerts.length;

  useEffect(() => {
    if (!current) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [current]);

  if (!current) return null;

  const next = () => {
    markSeen(current.key);
    setError(null);
    setQueue((q) => q.slice(1));
  };

  const act = () => {
    const { action } = current;
    if (action.type === "link") {
      next();
      router.push(action.href);
      return;
    }
    startTransition(async () => {
      try {
        if (action.type === "bump") await bumpRecruitment(action.jobPostId);
        if (action.type === "close") await closeRecruitment(action.jobPostId);
        if (action.type === "reopen") await reopenRecruitment(action.jobPostId);
        next();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "잠시 후 다시 시도해 주세요.");
      }
    });
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-neutral-900/40 px-4 py-6 sm:items-center">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-sm overflow-hidden rounded-2xl bg-neutral-0 shadow-lg"
      >
        <div className="relative flex justify-center bg-[radial-gradient(circle_at_50%_70%,var(--color-primary-100)_0%,var(--color-primary-50)_45%,var(--color-neutral-0)_75%)] px-6 pt-8 pb-2">
          {total > 1 && (
            <span className="absolute right-4 top-4 rounded-full bg-neutral-0/80 px-2 py-0.5 text-caption font-semibold text-neutral-500">
              {total - queue.length + 1} / {total}
            </span>
          )}
          <Image src={`/images/owner-alerts/${current.kind}.webp`} alt="" width={140} height={140} priority />
        </div>
        <div className="px-6 pb-6 pt-3 text-center">
          <h2 id={titleId} className="text-h3 text-neutral-900">{current.title}</h2>
          <p className="mt-2 text-body-sm text-neutral-500">{current.description}</p>
          {error && <p className="mt-3 text-body-sm text-danger">{error}</p>}
          <div className="mt-6 grid grid-cols-[2fr_3fr] gap-2">
            <Button variant="secondary" size="lg" onClick={next} disabled={pending}>
              {queue.length > 1 ? "다음" : "닫기"}
            </Button>
            <Button size="lg" onClick={act} disabled={pending}>
              {pending ? "처리 중…" : current.actionLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
