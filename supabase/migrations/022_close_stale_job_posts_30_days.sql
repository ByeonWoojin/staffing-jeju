-- Close open job posts whose latest post/bump is older than 30 days.
-- Runs daily via Supabase Cron, same schedule as crawled post retention.

create or replace function public.close_stale_job_posts()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  closed_count bigint;
begin
  update public.job_posts
  set status = 'closed'
  where status = 'open'
    and coalesce(bumped_at, created_at) < now() - interval '30 days';

  get diagnostics closed_count = row_count;
  return closed_count;
end;
$$;

revoke all on function public.close_stale_job_posts() from public, anon, authenticated;

select cron.unschedule(jobid)
from cron.job
where jobname = 'close-stale-job-posts';

select cron.schedule(
  'close-stale-job-posts',
  '0 18 * * *', -- Every day at 03:00 Korea Standard Time (18:00 UTC)
  'select public.close_stale_job_posts();'
);

-- Apply immediately to posts that are already stale.
select public.close_stale_job_posts();
