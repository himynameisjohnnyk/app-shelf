-- "Update your app": lets creators send a new version of an app they already got approved.
-- Run AFTER supabase-submissions.sql: Supabase → SQL Editor → New query → paste this whole file → Run.
-- Safe to run again.
--
-- How it works: an update is a normal submission row with update_of set to the app's id.
-- It goes through the same virus scan and review queue. Only the person whose submission
-- was approved for that app (or an admin) can send an update for it.

alter table public.submissions add column if not exists update_of text;
alter table public.submissions add column if not exists release_notes text;
alter table public.submissions drop constraint if exists submissions_release_notes_len;
alter table public.submissions add constraint submissions_release_notes_len
  check (release_notes is null or length(release_notes) <= 2000);
alter table public.submissions drop constraint if exists submissions_update_needs_notes;
alter table public.submissions add constraint submissions_update_needs_notes
  check (update_of is null or (length(coalesce(release_notes, '')) between 3 and 2000 and version is not null));
create index if not exists submissions_update_of_idx on public.submissions (update_of);

-- True when the signed-in person owns this app (their submission for it was approved).
create or replace function public.owns_app(p_app_id text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.submissions
    where user_id = auth.uid() and status = 'approved'
      and (published_app_id = p_app_id or update_of = p_app_id)
  )
$$;
grant execute on function public.owns_app(text) to authenticated;

-- New submissions as before; an update only for an app you own (admins can update any).
drop policy if exists "submit as yourself" on public.submissions;
create policy "submit as yourself" on public.submissions for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and scan_status = 'waiting'
              and review_note is null and reviewed_at is null and published_app_id is null and scan_report is null
              and (update_of is null or public.owns_app(update_of) or public.is_admin()));
