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
