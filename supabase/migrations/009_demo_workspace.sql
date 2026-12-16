-- WaWay · demo workspace for expert feedback (December 2026)
--
-- What this does: fills one manager's workspace with 8 virtual team members
-- who already have lesson progress and check scores, so anyone who signs in
-- as that manager sees a living Team screen.
--
-- Before you run it:
--   1. Open https://waway.vercel.app, choose Manager, Sign up with the demo email
--      (for example yourname+demo@yourdomain.com) and a password you choose.
--   2. Finish the company setup in the app (any company name).
--   3. Put that same email on the line marked >>> below.
--   4. Supabase > SQL Editor > New query > paste this whole file > Run.
--
-- The virtual people cannot sign in: they have no password, and their emails end in
-- ".invalid", a domain that can never receive mail. Safe to run more than once:
-- it refreshes the same people instead of adding copies.

do $$
declare
  demo_email text := 'PUT-THE-DEMO-MANAGER-EMAIL-HERE';   -- >>> change this line
  owner_id uuid;
  cid uuid;
  p record;
  uid uuid;
  pemail text;
  n int;
  i int;
begin
  select id into owner_id from auth.users where lower(email) = lower(demo_email);
  if owner_id is null then
    raise exception 'No account with the email %. Sign up as a manager on the app first.', demo_email;
  end if;

  select id into cid from public.companies where owner = owner_id order by created_at limit 1;
  if cid is null then
    raise exception 'The account % has no company yet. Finish the manager setup in the app first.', demo_email;
  end if;

  -- Etiquette on, and the five departments the virtual team works in
  update public.companies
  set goals = (select array_agg(distinct g) from unnest(goals || array['etiquette']) g),
      departments = (select array_agg(distinct d) from unnest(departments || array['sales','mkt','eng','ops','fin']) d)
  where id = cid;

  -- Default learning plan, only if the manager has not set one yet
  if not exists (select 1 from public.required_lessons where company_id = cid) then
    insert into public.required_lessons (company_id, department, lesson_id)
    select cid, t.dept, unnest(t.lessons)
    from (values
      ('sales', array['d2','v3','v5','v13','v14']),
      ('mkt',   array['d1','v6','v11','v13']),
      ('eng',   array['d3','v6','v8','v12']),
      ('ops',   array['d4','v8','v9','v12']),
      ('fin',   array['d5','v8','v4'])
    ) as t(dept, lessons);
  end if;

  -- The virtual team: name, email tag, department, role, lessons done, scores, days since last activity
  for p in
    select * from (values
      ('Aiko Tanaka',  'aiko',   'sales', 'lead',   array['v1','v2','d2','v3','v5','v13'], array[100,95,92,100,88,96], 0),
      ('Marco López',  'marco',  'sales', 'member', array['v1','d2','v3'],                  array[80,100,90],          2),
      ('Priya Nair',   'priya',  'mkt',   'lead',   array['v1','v2','d1','v6','v11'],       array[96,90,88,92,84],     1),
      ('Haruto Mori',  'haruto', 'mkt',   'member', array['v1'],                            array[60],                 6),
      ('Daniel Kim',   'daniel', 'eng',   'lead',   array['v1','d3','v6','v8','v12'],       array[92,100,84,96,90],    0),
      ('Kenji Sato',   'kenji',  'eng',   'member', array['v1','d3'],                       array[72,68],              9),
      ('Lucas Martin', 'lucas',  'ops',   'member', array['v1'],                            array[64],                12),
      ('Sofia Ruiz',   'sofia',  'fin',   'member', array['v1','d5','v8'],                  array[88,92,80],           1)
    ) as t(name, tag, dept, role, lessons, scores, days)
  loop
    pemail := p.tag || '.demo@waway-demo.invalid';

    select id into uid from auth.users where lower(email) = pemail;
    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
      ) values (
        '00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', pemail, '', now(),
        '', '', '', '',
        '{"provider":"email","providers":["email"]}', jsonb_build_object('name', p.name), now(), now()
      );
    end if;

    insert into public.members (company_id, user_id, name, email, department, role, status)
    values (cid, uid, p.name, pemail, p.dept, p.role, 'active')
    on conflict (company_id, email) do update
      set user_id = excluded.user_id, name = excluded.name, department = excluded.department,
          role = excluded.role, status = 'active';

    -- Lessons finished every two days, ending p.days ago
    n := coalesce(array_length(p.lessons, 1), 0);
    for i in 1..n loop
      insert into public.progress (user_id, lesson_id, completed_at, score)
      values (uid, p.lessons[i], now() - make_interval(days => p.days + (n - i) * 2), p.scores[i])
      on conflict (user_id, lesson_id) do update
        set completed_at = excluded.completed_at, score = excluded.score;
    end loop;
  end loop;

  raise notice 'Demo team ready in company %', cid;
end $$;

-- To remove the virtual people later, run:
-- delete from auth.users where email like '%.demo@waway-demo.invalid';
