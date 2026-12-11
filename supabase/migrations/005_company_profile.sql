-- Company mission, values, welcome message and company lesson links (YouTube/Vimeo), shown to the team.
alter table public.companies add column if not exists profile jsonb not null default '{}'::jsonb;
