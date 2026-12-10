-- New Supabase projects no longer grant table access to the API roles automatically.
-- Signed-in users get table access; row-level security (001) still decides which rows they see.
-- The anonymous role gets nothing.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.companies, public.members, public.required_lessons, public.progress,
  public.onboarding, public.documents, public.bookings
to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on
  public.companies, public.members, public.required_lessons, public.progress,
  public.onboarding, public.documents, public.bookings
from anon;
