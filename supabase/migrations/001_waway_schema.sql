-- WaWay · database schema for Supabase
-- Paste this whole file into Supabase → SQL Editor → New query → Run.

-- 1. Companies (one per manager / founder)
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  form text,
  stage text,
  industry text,
  area text,
  size text,
  departments text[] not null default '{}',
  goals text[] not null default '{}',
  week1_on boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Members (everyone in the company, including the manager)
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies on delete cascade,
  user_id uuid references auth.users on delete set null,
  name text not null,
  email text not null,
  department text,
  role text not null default 'member' check (role in ('manager','lead','member')),
  status text not null default 'invited',
  created_at timestamptz not null default now(),
  unique (company_id, email)
);

-- 3. Required lessons per department (the Learning plan)
create table if not exists public.required_lessons (
  company_id uuid not null references public.companies on delete cascade,
  department text not null,
  lesson_id text not null,
  primary key (company_id, department, lesson_id)
);

-- 4. Lesson progress (one row per finished lesson)
create table if not exists public.progress (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  lesson_id text not null,
  completed_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

-- 5. Onboarding answers
create table if not exists public.onboarding (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  answers jsonb not null,
  updated_at timestamptz not null default now()
);

-- 6. Documents (file itself lives in Storage, bucket "documents")
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  doc_type text not null,
  file_path text not null,
  file_name text not null,
  uploaded_at timestamptz not null default now(),
  unique (owner, doc_type)
);

-- 7. Bookings with experts
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  expert_id text not null,
  starts_at timestamptz,
  mode text,
  subject text,
  body text,
  calendar_event_id text,
  created_at timestamptz not null default now()
);

-- Helper functions (security definer avoids policy loops)
create or replace function public.is_owner(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from companies where id = cid and owner = auth.uid());
$$;

create or replace function public.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where company_id = cid and user_id = auth.uid());
$$;

create or replace function public.lead_of(cid uuid, dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where company_id = cid and user_id = auth.uid() and role = 'lead' and department = dept);
$$;

-- Can the current user see this person's progress? (owner of their company, or lead of their department)
create or replace function public.can_see_user(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select target = auth.uid() or exists (
    select 1 from members m
    where m.user_id = target
      and (public.is_owner(m.company_id) or public.lead_of(m.company_id, m.department))
  );
$$;

-- When someone logs in, link them to any invite sent to their email
create or replace function public.claim_membership() returns void
language sql security definer set search_path = public as $$
  update members set user_id = auth.uid(), status = 'active'
  where user_id is null and lower(email) = lower(auth.jwt() ->> 'email');
$$;
grant execute on function public.claim_membership() to authenticated;

-- Row level security: nobody sees anything unless a policy allows it
alter table public.companies enable row level security;
alter table public.members enable row level security;
alter table public.required_lessons enable row level security;
alter table public.progress enable row level security;
alter table public.onboarding enable row level security;
alter table public.documents enable row level security;
alter table public.bookings enable row level security;

create policy "owner manages company" on public.companies for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy "members read company" on public.companies for select using (public.is_member(id));

create policy "owner manages members" on public.members for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy "see yourself" on public.members for select using (user_id = auth.uid());
create policy "lead sees department" on public.members for select using (public.lead_of(company_id, department));

create policy "owner manages plan" on public.required_lessons for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy "members read plan" on public.required_lessons for select using (public.is_member(company_id));

create policy "own progress" on public.progress for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "managers and leads read progress" on public.progress for select using (public.can_see_user(user_id));

create policy "own onboarding" on public.onboarding for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "managers and leads read onboarding" on public.onboarding for select using (public.can_see_user(user_id));

create policy "own documents" on public.documents for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy "own bookings" on public.bookings for all using (owner = auth.uid()) with check (owner = auth.uid());

-- Private storage bucket for document copies: each user only reaches their own folder
insert into storage.buckets (id, name, public) values ('documents', 'documents', false) on conflict (id) do nothing;
create policy "own files read" on storage.objects for select using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files write" on storage.objects for insert with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files update" on storage.objects for update using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files delete" on storage.objects for delete using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
