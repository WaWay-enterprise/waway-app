-- Manager setting: require team members to take path lessons in order (off by default).
alter table public.companies add column if not exists in_order boolean not null default false;
