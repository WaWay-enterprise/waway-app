-- WaWay · Launch product data (December 2026)
-- Etiquette and Launch are separate products. Launch keeps the founder's business type
-- (which licence steps the roadmap shows) and which roadmap steps are done.
-- companies.goals already holds the product: ['etiquette'] or ['launch'].
alter table public.companies add column if not exists biz text;
alter table public.companies add column if not exists launch_done jsonb not null default '{}'::jsonb;
-- Row level security: the existing "owner manages company" policy already covers these columns.
