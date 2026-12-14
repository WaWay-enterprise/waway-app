-- WaWay · demo team for presentations (December 2026)
-- Adds a fictional team to the workspace called 'WaWay Test Foods'.
-- Every demo email is a "+alias" of the owner's own email (for example you+aiko@gmail.com),
-- so nothing can reach a stranger and you can sign in as any of them with email + password.
-- Safe to run more than once.

-- 1. Turn on Etiquette for the workspace and give it departments
update public.companies
set goals = (select array_agg(distinct g) from unnest(goals || array['etiquette']) g),
    departments = case when cardinality(departments) = 0 then array['sales','mkt','eng','ops'] else departments end
where name = 'WaWay Test Foods';

-- 2. Invite the fictional team
with co as (
  select c.id, u.email
  from public.companies c join auth.users u on u.id = c.owner
  where c.name = 'WaWay Test Foods'
  limit 1
)
insert into public.members (company_id, name, email, department, role, status)
select co.id, m.name,
       lower(split_part(co.email, '@', 1) || '+' || m.tag || '@' || split_part(co.email, '@', 2)),
       m.dept, m.role, 'invited'
from co, (values
  ('Aiko Tanaka',  'aiko',   'sales', 'lead'),
  ('Marco López',  'marco',  'sales', 'member'),
  ('Priya Nair',   'priya',  'mkt',   'lead'),
  ('Haruto Mori',  'haruto', 'mkt',   'member'),
  ('Daniel Kim',   'daniel', 'eng',   'lead'),
  ('Kenji Sato',   'kenji',  'eng',   'member'),
  ('Lucas Martin', 'lucas',  'ops',   'member')
) as m(name, tag, dept, role)
on conflict (company_id, email) do nothing;

-- 3. Show the sign-in emails
select m.name, m.role, m.department, m.email
from public.members m join public.companies c on c.id = m.company_id
where c.name = 'WaWay Test Foods' and m.role <> 'manager'
order by m.department, m.role desc;
