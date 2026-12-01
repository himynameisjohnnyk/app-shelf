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
