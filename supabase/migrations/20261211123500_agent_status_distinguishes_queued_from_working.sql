-- A queued employee has assigned work but has not started executing it.
-- Keep it distinct from working so the office dashboard reports real state.

alter table public.agents drop constraint agents_status_check;
alter table public.agents
  add constraint agents_status_check
  check (status = any (array['planned','ready','queued','working','paused','error','retired']::text[]));
