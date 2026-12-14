-- WaWay · lesson-check scores (December 2026)
-- Each finished lesson can store the person's best score (0–100) on its 5-question check.
-- Managers already read progress for their team, so they see the scores with no new rules.
alter table public.progress add column if not exists score smallint check (score between 0 and 100);
