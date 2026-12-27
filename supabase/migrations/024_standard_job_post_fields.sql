-- 표준 공고 형식 (docs/JOB_POST_STANDARD.md). 기존 칸(title, work_time 등)은 그대로 두고
-- 저장할 때 표준 값에서 만들어 채운다. 상세 화면을 표준 칸으로 바꾸면 기존 칸을 정리한다.
alter table public.job_posts
  add column if not exists tagline text,
  add column if not exists age_min integer check (age_min between 15 and 99),
  add column if not exists age_max integer check (age_max between 15 and 99),
  add column if not exists schedule_type text check (schedule_type in ('cycle', 'monthly')),
  add column if not exists monthly_work_days integer check (monthly_work_days between 1 and 31),
  add column if not exists schedule_flexible boolean not null default false,
  add column if not exists work_shifts jsonb not null default '[]'::jsonb,
  add column if not exists daily_hours text,
  add column if not exists work_tasks text[] not null default '{}',
  add column if not exists meal_types text[] not null default '{}',
  add column if not exists party_kind text check (party_kind in ('none', 'party', 'potluck')),
  add column if not exists party_required boolean,
  add column if not exists room_type text check (room_type in ('private', 'double', 'dorm')),
  add column if not exists room_gender_separated boolean,
  add column if not exists perks text[] not null default '{}',
  add column if not exists intro_vibe text,
  add column if not exists intro_daily text,
  -- 한 모집글 안의 여러 자리 (파티 스탭 + 객실 스탭 등). 2개 이상일 때만 채운다. 모양: src/lib/job-import/standard.ts RoleFields
  add column if not exists roles jsonb not null default '[]'::jsonb;

-- AI 불러오기 횟수 (사장님당 하루 5회). 원문은 저장하지 않는다.
create table if not exists public.job_post_imports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  source text not null,
  created_at timestamptz not null default now()
);
create index if not exists job_post_imports_owner_created_idx
  on public.job_post_imports (owner_id, created_at desc);
alter table public.job_post_imports enable row level security;
revoke all on public.job_post_imports from anon, authenticated;
grant select, insert on public.job_post_imports to service_role;
