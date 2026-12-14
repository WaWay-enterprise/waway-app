-- WaWay · daily limit for the AI concierge (needed after moving from Netlify to Vercel)
-- The server function /api/concierge calls bump_concierge() once per question.
-- It adds one to today's count (Japan date) and returns the new total.

create table if not exists public.concierge_usage (
  day date primary key,
  n integer not null default 0
);
alter table public.concierge_usage enable row level security;   -- nobody reads or writes it directly

create or replace function public.bump_concierge() returns integer
language sql security definer set search_path = public as $$
  insert into concierge_usage (day, n) values ((now() at time zone 'Asia/Tokyo')::date, 1)
  on conflict (day) do update set n = concierge_usage.n + 1
  returning n;
$$;
revoke all on function public.bump_concierge() from public;
grant execute on function public.bump_concierge() to anon, authenticated;
