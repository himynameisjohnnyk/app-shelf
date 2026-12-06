-- ALL-IN-ONE SETUP: star ratings + click counter + app submissions.
-- Supabase → SQL Editor → New query → paste this whole file → Run. Safe to run again.

-- Star ratings database.
-- Paste this whole file into Supabase → SQL Editor → "Run". You only do this once.

create table if not exists public.ratings (
  app_id     text        not null,
  client_id  uuid        not null,   -- random id stored in the visitor's browser
  stars      smallint    not null check (stars between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (app_id, client_id)    -- one rating per app per browser
);

-- Lock the table: visitors can't read or write it directly.
alter table public.ratings enable row level security;
revoke all on public.ratings from anon, authenticated;

-- Public summary: average stars and count per app.
create or replace view public.rating_summary as
  select app_id,
         round(avg(stars)::numeric, 2) as avg_stars,
         count(*)                      as rating_count
  from public.ratings
  group by app_id;
grant select on public.rating_summary to anon, authenticated;

-- The only way to rate: add or change your own rating.
create or replace function public.rate_app(p_app_id text, p_client_id uuid, p_stars int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_stars < 1 or p_stars > 5 then
    raise exception 'stars must be 1-5';
  end if;
  if length(p_app_id) > 80 then
    raise exception 'bad app id';
  end if;
  insert into public.ratings (app_id, client_id, stars)
  values (p_app_id, p_client_id, p_stars)
  on conflict (app_id, client_id)
  do update set stars = excluded.stars, updated_at = now();
end;
$$;
revoke all on function public.rate_app(text, uuid, int) from public;
grant execute on function public.rate_app(text, uuid, int) to anon, authenticated;

-- Click counter for each app (views, launches, downloads).
-- Run after supabase-setup.sql: Supabase → SQL Editor → paste this whole file → "Run".
-- Each browser counts at most once per app, per kind, per day, so refreshing or spamming
-- the button doesn't inflate the numbers.

create table if not exists public.app_clicks (
  app_id    text not null check (length(app_id) between 1 and 80),
  kind      text not null check (kind in ('view', 'launch', 'download')),
  client_id uuid not null,          -- the same random browser id the ratings use
  day       date not null default current_date,
  primary key (app_id, kind, client_id, day)
);
alter table public.app_clicks enable row level security;
revoke all on public.app_clicks from anon, authenticated;

-- Public totals per app.
create or replace view public.click_summary as
  select app_id,
         count(*) filter (where kind = 'view')     as views,
         count(*) filter (where kind = 'launch')   as launches,
         count(*) filter (where kind = 'download') as downloads
  from public.app_clicks
  group by app_id;
grant select on public.click_summary to anon, authenticated;

-- The only way to add a click.
create or replace function public.track_click(p_app_id text, p_kind text, p_client_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_kind not in ('view', 'launch', 'download') or length(p_app_id) > 80 or p_app_id !~ '^[a-z0-9-]+$' then
    return;
  end if;
  insert into public.app_clicks (app_id, kind, client_id)
  values (p_app_id, p_kind, p_client_id)
  on conflict do nothing;
end;
$$;
revoke all on function public.track_click(text, text, uuid) from public;
grant execute on function public.track_click(text, text, uuid) to anon, authenticated;

-- "Submit your own app" database.
-- Run this AFTER supabase-setup.sql: Supabase → SQL Editor → paste this whole file → "Run".
-- Then make yourself the admin (see the last block of this file).

-- ---------- Who is an admin ----------
create table if not exists public.site_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.site_admins enable row level security;
revoke all on public.site_admins from anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.site_admins where user_id = auth.uid()) $$;
grant execute on function public.is_admin() to authenticated;

-- ---------- Submissions ----------
create table if not exists public.submissions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at       timestamptz not null default now(),
  status           text not null default 'pending'
                   check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  -- the app
  name             text not null check (length(name) between 2 and 60),
  category         text not null check (category in ('games', 'utilities', 'other')),
  platforms        text[] not null check (platforms <@ array['web','desktop','android','ios']::text[] and cardinality(platforms) > 0),
  summary          text not null check (length(summary) between 5 and 140),
  description      text not null default '' check (length(description) <= 4000),
  kind             text not null check (kind in ('web', 'download')),
  web_url          text check (web_url is null or web_url ~ '^https://'),
  download_url     text check (download_url is null or download_url ~ '^https://'),
  file_path        text,        -- uploaded installer in the "submissions" bucket
  file_name        text,
  file_size        bigint,
  icon_path        text,
  screenshot_paths text[] not null default '{}',
  version          text check (version is null or length(version) <= 20),
  -- the creator
  creator_name     text not null check (length(creator_name) between 2 and 40),
  creator_link     text check (creator_link is null or creator_link ~ '^https://'),
  donate_coin      text check (donate_coin is null or donate_coin in ('BTC', 'ETH', 'SOL', 'ALGO')),
  donate_address   text check (donate_address is null or donate_address ~ '^[A-Za-z0-9]{20,120}$'),
  agreed_terms     boolean not null check (agreed_terms),
  -- review
  scan_status      text not null default 'waiting'
                   check (scan_status in ('waiting', 'scanning', 'clean', 'flagged', 'error', 'nothing_to_scan')),
  scan_report      jsonb,
  review_note      text,
  reviewed_at      timestamptz,
  published_app_id text
);
create index if not exists submissions_user_idx on public.submissions (user_id);
create index if not exists submissions_status_idx on public.submissions (status);

alter table public.submissions enable row level security;
revoke all on public.submissions from anon;
grant select, insert, update, delete on public.submissions to authenticated;
-- The virus-scan function works as the server role, so it needs access too.
grant select, insert, update, delete on public.submissions to service_role;
grant select on public.site_admins to service_role;

drop policy if exists "read own or admin" on public.submissions;
create policy "read own or admin" on public.submissions for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "submit as yourself" on public.submissions;
create policy "submit as yourself" on public.submissions for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and scan_status = 'waiting'
              and review_note is null and reviewed_at is null and published_app_id is null and scan_report is null);

drop policy if exists "admin reviews" on public.submissions;
create policy "admin reviews" on public.submissions for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "withdraw own pending" on public.submissions;
create policy "withdraw own pending" on public.submissions for delete to authenticated
  using (user_id = auth.uid() and status = 'pending');

-- Anti-spam: at most 3 submissions waiting for review per person, 10 per day.
create or replace function public.limit_submissions()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if (select count(*) from public.submissions where user_id = new.user_id and status = 'pending') >= 3 then
    raise exception 'You already have 3 apps waiting for review. Please wait for those first.';
  end if;
  if (select count(*) from public.submissions where user_id = new.user_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Daily submission limit reached. Try again tomorrow.';
  end if;
  return new;
end $$;
drop trigger if exists limit_submissions on public.submissions;
create trigger limit_submissions before insert on public.submissions
  for each row execute function public.limit_submissions();

-- ---------- File storage ----------
-- Private bucket. Each person can only upload into their own folder (named after their user id).
-- 50 MB per file is the Supabase free-plan limit; bigger apps can paste a download link instead.
insert into storage.buckets (id, name, public, file_size_limit)
values ('submissions', 'submissions', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "upload into own folder" on storage.objects;
create policy "upload into own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'submissions' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "read own files or admin" on storage.objects;
create policy "read own files or admin" on storage.objects for select to authenticated
  using (bucket_id = 'submissions' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "admin deletes files" on storage.objects;
create policy "admin deletes files" on storage.objects for delete to authenticated
  using (bucket_id = 'submissions' and public.is_admin());

-- ---------- Make yourself the admin ----------
-- 1. Open your site's "Submit an app" page and sign in with your email once.
-- 2. Put that email between the quotes below, then run ONLY these two lines.
-- insert into public.site_admins (user_id)
--   select id from auth.users where email = 'you@example.com';

-- ---------- App updates (supabase-updates.sql) ----------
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
