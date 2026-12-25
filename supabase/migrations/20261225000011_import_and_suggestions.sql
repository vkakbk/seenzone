-- Bringing in a history from another site, and suggestions based on what you like.

create table public.not_for_me (
  user_id uuid not null references public.profiles (id) on delete restrict,
  title_id bigint not null references public.titles (id) on delete restrict,
  at timestamptz not null default now(),
  primary key (user_id, title_id)
);
create index not_for_me_title_idx on public.not_for_me (title_id);

create function private.erase_skips() returns trigger
language plpgsql security definer set search_path = '' as $$
begin delete from public.not_for_me where user_id = new.id; return null; end $$;
create trigger erase_skips after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_skips();

-- One call for each batch of titles being matched, so nobody can use us to hammer TMDB.
create function public.may_import(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  perform private.spend(p_user, 'import', 600, interval '1 hour');
end $$;

-- Each item: type, id, name, poster, year, and either want, or seen with an optional date, rating, season and episode.
-- What's already on the person's list always wins.
create function public.import_titles(p_user uuid, p_items jsonb) returns table (seen integer, rated integer, wanted integer)
language plpgsql security definer set search_path = '' as $$
declare v_seen integer; v_rated integer; v_wanted integer;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if jsonb_array_length(p_items) > 200 then raise exception 'too_many'; end if;
  perform 1 from public.profiles where id = p_user for update; -- one batch at a time, so the want list limit holds

  create temp table if not exists pg_temp.incoming (type public.media_type, id integer, name text, poster text, year integer, want boolean, seen_on date, rating integer, season integer, episode integer) on commit drop;
  truncate pg_temp.incoming;
  insert into pg_temp.incoming select * from jsonb_to_recordset(p_items)
    as x (type public.media_type, id integer, name text, poster text, year integer, want boolean, seen_on date, rating integer, season integer, episode integer);

  insert into public.titles as t (media_type, tmdb_id, name, poster_path, year)
  select distinct on (i.type, i.id) i.type, i.id, i.name, i.poster, i.year from pg_temp.incoming i
  on conflict (media_type, tmdb_id) do nothing;

  with added as (
    insert into public.seen (user_id, title_id, media_type, season_number, episode_number, seen_at)
    select p_user, t.id, t.media_type, i.season, i.episode, coalesce(least(greatest(min(i.seen_on), '1900-01-01'::date) + interval '12 hours', now()), now())
    from pg_temp.incoming i join public.titles t on t.media_type = i.type and t.tmdb_id = i.id where not i.want
    group by t.id, i.season, i.episode on conflict do nothing returning 1)
  select count(*) into v_seen from added;

  with added as (
    insert into public.ratings (user_id, title_id, media_type, season_number, value)
    select distinct on (t.id) p_user, t.id, t.media_type, null::integer, i.rating
    from pg_temp.incoming i join public.titles t on t.media_type = i.type and t.tmdb_id = i.id
    where not i.want and i.type = 'movie' and i.rating between 1 and 10 on conflict do nothing returning 1)
  select count(*) into v_rated from added;

  with added as (
    insert into public.want_list (user_id, title_id)
    select distinct p_user, t.id from pg_temp.incoming i join public.titles t on t.media_type = i.type and t.tmdb_id = i.id
    where i.want and not exists (select 1 from public.seen s where s.user_id = p_user and s.title_id = t.id)
      and not exists (select 1 from public.want_list w where w.user_id = p_user and w.title_id = t.id)
    limit greatest(0, 2000 - (select count(*) from public.want_list where user_id = p_user))
    on conflict do nothing returning 1)
  select count(*) into v_wanted from added;
  return query select v_seen, v_rated, v_wanted;
end $$;

create function public.skip_title(p_user uuid, p_type public.media_type, p_tmdb_id integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  select id into v_title from public.titles where media_type = p_type and tmdb_id = p_tmdb_id;
  if v_title is null then raise exception 'not_found'; end if;
  perform private.spend(p_user, 'skip', 120, interval '10 minutes');
  insert into public.not_for_me (user_id, title_id) values (p_user, v_title) on conflict do nothing;
end $$;

-- Favourites first, then what you rated 8 or more. A show counts once, by its best season.
create function public.my_likes(p_limit integer)
returns table (media_type public.media_type, tmdb_id integer, name text, weight integer)
language sql stable security definer set search_path = '' as $$
  select t.media_type, t.tmdb_id, t.name, sum(x.w)::integer from (
    select f.title_id, 3 as w from public.favourites f where f.user_id = (select auth.uid())
    union all
    select r.title_id, max(r.value) - 7 from public.ratings r where r.user_id = (select auth.uid()) and r.value >= 8 group by r.title_id
  ) x join public.titles t on t.id = x.title_id
  group by t.id order by sum(x.w) desc, max((select max(s.seen_at) from public.seen s where s.user_id = (select auth.uid()) and s.title_id = t.id)) desc nulls last, t.id desc
  limit least(p_limit, 60);
$$;
create function public.my_skips() returns table (media_type public.media_type, tmdb_id integer)
language sql stable security definer set search_path = '' as $$
  select t.media_type, t.tmdb_id from public.not_for_me x join public.titles t on t.id = x.title_id where x.user_id = (select auth.uid());
$$;

create or replace function private.bell_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'notifications', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('about', b.kind, 'at', b.at, 'from', b.who, 'title', b.title, 'read', not b.unread)) order by b.at), '[]') from private.bell(auth.uid()) b),
    'shows_you_stopped', (select coalesce(jsonb_agg(jsonb_build_object('title', t.name, 'at', x.stopped_at) order by x.stopped_at), '[]') from public.stopped_shows x join public.titles t on t.id = x.title_id where x.user_id = auth.uid()),
    'suggestions_turned_down', (select coalesce(jsonb_agg(jsonb_build_object('title', t.name, 'at', x.at) order by x.at), '[]') from public.not_for_me x join public.titles t on t.id = x.title_id where x.user_id = auth.uid()));
$$;

alter table public.not_for_me enable row level security;
revoke all on public.not_for_me from anon, authenticated, service_role;
grant select on public.not_for_me to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.may_import(uuid), public.import_titles(uuid, jsonb), public.skip_title(uuid, public.media_type, integer), public.my_likes(integer), public.my_skips()
  from public, anon, authenticated, service_role;
grant execute on function public.may_import(uuid), public.import_titles(uuid, jsonb), public.skip_title(uuid, public.media_type, integer) to service_role;
grant execute on function public.my_likes(integer), public.my_skips() to authenticated;
