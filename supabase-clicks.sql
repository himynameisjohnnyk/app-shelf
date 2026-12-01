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
