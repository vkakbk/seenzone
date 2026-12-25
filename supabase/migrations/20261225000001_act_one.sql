-- Act 1: accounts, moderation groundwork, and what people have seen.
-- Every write goes through the server (service_role), except un-marking your own titles.

create type public.app_role as enum ('member', 'moderator', 'admin', 'superadmin');
create type public.media_type as enum ('movie', 'tv');
create type public.report_status as enum ('open', 'actioned', 'dismissed');

-- "restrict": accounts are soft-deleted, so moderation evidence survives.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  role public.app_role not null default 'member',
  adult_confirmed_at timestamptz not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- A small copy of TMDB data so a watched list can be shown.
-- TMDB forbids caching beyond 6 months: refreshed_at says when a row is due.
create table public.titles (
  id bigint generated always as identity primary key,
  media_type public.media_type not null,
  tmdb_id integer not null check (tmdb_id > 0),
  name text not null,
  poster_path text,
  year integer,
  refreshed_at timestamptz not null default now(),
  unique (media_type, tmdb_id),
  unique (id, media_type)
);

-- One row per film, or per episode of a show.
create table public.seen (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  title_id bigint not null,
  media_type public.media_type not null,
  season_number integer,
  episode_number integer,
  seen_at timestamptz not null default now(),
  foreign key (title_id, media_type) references public.titles (id, media_type),
  constraint seen_shape check (
    (media_type = 'movie' and season_number is null and episode_number is null)
    or (media_type = 'tv'
        and season_number is not null and season_number >= 0
        and episode_number is not null and episode_number >= 0)
  ),
  constraint seen_once unique nulls not distinct (user_id, title_id, season_number, episode_number)
);
create index seen_title_idx on public.seen (title_id, media_type);

create table public.bans (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  issued_by uuid references public.profiles (id) on delete restrict,
  reason text not null check (length(reason) between 1 and 1000),
  starts_at timestamptz not null default now(),
  ends_at timestamptz check (ends_at > starts_at), -- null: permanent
  lifted_at timestamptz
);
create index bans_user_idx on public.bans (user_id);
create index bans_issuer_idx on public.bans (issued_by);

-- Reviews and messages become reportable in Acts 2 and 3.
create table public.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references public.profiles (id) on delete restrict,
  target_type text not null check (target_type in ('profile', 'review', 'message')),
  target_id text not null,
  reason text not null check (length(reason) between 1 and 1000),
  status public.report_status not null default 'open',
  handled_by uuid references public.profiles (id) on delete restrict,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index reports_queue_idx on public.reports (status, created_at);
create index reports_handler_idx on public.reports (handled_by);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid, -- null: done by the server or a script
  action text not null,
  target_table text not null,
  target_id text not null,
  before jsonb,
  after jsonb
);

-- Helpers live outside the API.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
    where id = (select auth.uid()) and deleted_at is null and role <> 'member');
$$;

create function private.is_blocked(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where id = p_user and deleted_at is null)
    or exists (select 1 from public.bans
      where user_id = p_user and lifted_at is null
        and starts_at <= now() and (ends_at is null or ends_at > now()));
$$;

create function private.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (actor_id, action, target_table, target_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name,
    coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id'), to_jsonb(old), to_jsonb(new));
  return null;
end $$;

create trigger audit_bans after insert or update or delete on public.bans
  for each row execute function private.write_audit();
create trigger audit_reports after update or delete on public.reports
  for each row execute function private.write_audit();
create trigger audit_profiles after update or delete on public.profiles
  for each row execute function private.write_audit();

create function private.refuse_change() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'The audit log cannot be changed'; end $$;
create trigger audit_log_is_permanent before update or delete or truncate on public.audit_log
  for each statement execute function private.refuse_change();

-- The age and username rules hold even if someone calls the auth API directly.
create function private.create_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_user_meta_data ->> 'adult_confirmed', '') <> 'true' then
    raise exception 'Age confirmation is required';
  end if;
  insert into public.profiles (id, username, adult_confirmed_at)
  values (new.id, new.raw_user_meta_data ->> 'username', now());
  return new;
end $$;
create trigger create_profile after insert on auth.users
  for each row execute function private.create_profile();

-- Server only. The same email may retry a sign-up it never finished.
create function public.username_taken(p_username text, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.username = p_username and lower(u.email) <> lower(p_email));
$$;

create function public.mark_seen(
  p_user uuid, p_type public.media_type, p_tmdb_id integer, p_name text,
  p_poster text, p_year integer, p_season integer, p_episodes integer[]
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  if private.is_blocked(p_user) then
    raise exception 'This account cannot do that' using errcode = '42501';
  end if;
  insert into public.titles as t (media_type, tmdb_id, name, poster_path, year)
  values (p_type, p_tmdb_id, p_name, p_poster, p_year)
  on conflict (media_type, tmdb_id) do update
    set name = excluded.name, poster_path = excluded.poster_path,
        year = excluded.year, refreshed_at = now()
  returning t.id into v_title;

  if p_type = 'movie' then
    insert into public.seen (user_id, title_id, media_type)
    values (p_user, v_title, p_type) on conflict do nothing;
  else
    insert into public.seen (user_id, title_id, media_type, season_number, episode_number)
    select p_user, v_title, p_type, p_season, e from unnest(p_episodes) e
    on conflict do nothing;
  end if;
end $$;

-- These two run as the caller, so row security limits them to their own rows.
create function public.seen_among(p_type public.media_type, p_ids integer[])
returns table (tmdb_id integer, items bigint)
language sql stable set search_path = '' as $$
  select t.tmdb_id, count(*) from public.seen s join public.titles t on t.id = s.title_id
  where s.user_id = (select auth.uid()) and t.media_type = p_type and t.tmdb_id = any (p_ids)
  group by t.tmdb_id;
$$;

create function public.my_seen(p_limit integer, p_offset integer)
returns table (media_type public.media_type, tmdb_id integer, name text,
  poster_path text, year integer, items bigint, last_seen timestamptz)
language sql stable set search_path = '' as $$
  select t.media_type, t.tmdb_id, t.name, t.poster_path, t.year, count(*), max(s.seen_at)
  from public.seen s join public.titles t on t.id = s.title_id
  where s.user_id = (select auth.uid())
  group by t.id order by max(s.seen_at) desc, t.id desc
  limit least(p_limit, 100) offset p_offset;
$$;

alter table public.profiles enable row level security;
alter table public.titles enable row level security;
alter table public.seen enable row level security;
alter table public.bans enable row level security;
alter table public.reports enable row level security;
alter table public.audit_log enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

grant select on public.titles to anon, authenticated;
grant select on public.profiles, public.bans, public.reports, public.audit_log to authenticated;
grant select, delete on public.seen to authenticated;
grant select, insert, update, delete on public.profiles, public.titles, public.seen,
  public.bans, public.reports to service_role;
grant select on public.audit_log to service_role;
grant execute on function private.is_staff() to authenticated;
grant execute on function public.seen_among(public.media_type, integer[]),
  public.my_seen(integer, integer) to authenticated;
grant execute on function public.username_taken(text, text),
  public.mark_seen(uuid, public.media_type, integer, text, text, integer, integer, integer[])
  to service_role;

create policy "titles are public" on public.titles for select using (true);
create policy "own profile or staff" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_staff()));
create policy "read own seen" on public.seen for select to authenticated
  using (user_id = (select auth.uid()));
create policy "remove own seen" on public.seen for delete to authenticated
  using (user_id = (select auth.uid()));
create policy "own bans or staff" on public.bans for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_staff()));
create policy "staff read reports" on public.reports for select to authenticated
  using ((select private.is_staff()));
create policy "staff read audit log" on public.audit_log for select to authenticated
  using ((select private.is_staff()));
