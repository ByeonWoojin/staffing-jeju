-- New posts used to be inserted with bumped_at = null, which sorted them below
-- older bumped posts. Treat the creation time as the first "activity".
update public.job_posts
set bumped_at = created_at
where bumped_at is null;
