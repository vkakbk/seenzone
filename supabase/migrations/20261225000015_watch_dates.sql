-- When you watched something, and when you watched it again.

create function private.today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'UTC')::date; $$;

-- seen_at stays the moment something was marked. Null here means the person doesn't remember.
alter table public.seen add column watched_on date default (now() at time zone 'UTC')::date;
update public.seen set watched_on = (seen_at at time zone 'UTC')::date;

create table public.rewatches (
  seen_id bigint not null references public.seen (id) on delete cascade,
  watched_on date not null check (watched_on >= '1900-01-01'),
  primary key (seen_id, watched_on)
);

-- The day comes from the person's own clock, which can be a day ahead of ours.
drop function public.mark_seen(uuid, public.media_type, integer, text, text, integer, integer, integer[]);
create function public.mark_seen(
  p_user uuid, p_type public.media_type, p_tmdb_id integer, p_name text,
  p_poster text, p_year integer, p_season integer, p_episodes integer[], p_day date default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint; v_day date := case when p_day between private.today() - 1 and private.today() + 1 then p_day else private.today() end;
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
    insert into public.seen (user_id, title_id, media_type, watched_on)
    values (p_user, v_title, p_type, v_day) on conflict do nothing;
  else
    insert into public.seen (user_id, title_id, media_type, season_number, episode_number, watched_on)
    select p_user, v_title, p_type, p_season, e, v_day from unnest(p_episodes) e
    on conflict do nothing;
  end if;
end $$;

-- "set": the day you watched it (null: don't remember). "again": one more time. "remove": take one of those back.
-- For a show, this covers every episode of the season you've marked.
create function public.change_dates(p_user uuid, p_type public.media_type, p_tmdb_id integer, p_season integer, p_what text, p_day date) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[]; v_done integer;
begin
  perform private.spend(p_user, 'dates', 120, interval '10 minutes');
  if p_day is null and p_what <> 'set' or p_day not between '1900-01-01' and private.today() + 1 then raise exception 'bad_day'; end if;
  select array_agg(s.id) into v_ids from public.seen s join public.titles t on t.id = s.title_id
  where s.user_id = p_user and t.media_type = p_type and t.tmdb_id = p_tmdb_id and s.season_number is not distinct from p_season;
  if v_ids is null then raise exception 'not_seen'; end if;
  if p_what = 'set' then
    update public.seen set watched_on = p_day where id = any (v_ids);
    delete from public.rewatches where seen_id = any (v_ids) and watched_on = p_day;
  elsif p_what = 'again' then
    if (select count(distinct watched_on) from public.rewatches where seen_id = any (v_ids)) >= 100 then raise exception 'too_many'; end if;
    insert into public.rewatches (seen_id, watched_on)
    select s.id, p_day from public.seen s where s.id = any (v_ids) and s.watched_on is distinct from p_day on conflict do nothing;
    get diagnostics v_done = row_count;
    if v_done = 0 then raise exception 'same_day'; end if;
  elsif p_what = 'remove' then
    delete from public.rewatches where seen_id = any (v_ids) and watched_on = p_day;
  end if;
end $$;

create function public.my_dates(p_type public.media_type, p_tmdb_id integer, p_season integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (select s.id, s.watched_on from public.seen s join public.titles t on t.id = s.title_id
    where s.user_id = (select auth.uid()) and t.media_type = p_type and t.tmdb_id = p_tmdb_id and s.season_number is not distinct from p_season)
  select jsonb_build_object('items', count(*), 'undated', count(*) filter (where watched_on is null), 'from', min(watched_on), 'to', max(watched_on),
    'again', (select coalesce(jsonb_agg(d order by d desc), '[]') from (select distinct r.watched_on as d from public.rewatches r where r.seen_id in (select id from mine)) x)) from mine;
$$;

-- Every watch and rewatch with a date, for the signed-in person.
create function private.my_watches(p_from date, p_to date)
returns table (title_id bigint, media_type public.media_type, season integer, episode integer, day date, again boolean)
language sql stable security definer set search_path = '' as $$
  select s.title_id, s.media_type, s.season_number, s.episode_number, s.watched_on, false from public.seen s
    where s.user_id = (select auth.uid()) and s.watched_on >= p_from and s.watched_on < p_to
  union all
  select s.title_id, s.media_type, s.season_number, s.episode_number, r.watched_on, true from public.seen s join public.rewatches r on r.seen_id = s.id
    where s.user_id = (select auth.uid()) and r.watched_on >= p_from and r.watched_on < p_to;
$$;

-- One month of the diary, one line for each film and for each season on each day.
create function public.my_diary(p_month date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with days as (
    select w.day, w.title_id, w.season, w.again, array_agg(w.episode order by w.episode) filter (where w.episode is not null) as episodes
    from private.my_watches(date_trunc('month', p_month)::date, (date_trunc('month', p_month) + interval '1 month')::date) w group by 1, 2, 3, 4)
  select jsonb_build_object(
    'first', (select min(w.day) from private.my_watches('-infinity', 'infinity') w), 'undated', (select count(*) from public.seen where user_id = (select auth.uid()) and watched_on is null),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'type', t.media_type, 'id', t.tmdb_id, 'name', t.name, 'poster', t.poster_path, 'year', t.year, 'season', d.season, 'episodes', d.episodes, 'again', d.again,
      'rating', (select g.value from public.ratings g where g.user_id = (select auth.uid()) and g.title_id = t.id and g.season_number is not distinct from d.season)) order by d.day desc, t.name, d.season), '[]')
      from days d join public.titles t on t.id = d.title_id));
$$;

create or replace function public.my_years() returns table (year integer, titles bigint)
language sql stable security definer set search_path = '' as $$
  select extract(year from w.day)::integer, count(distinct w.title_id) from private.my_watches('-infinity', 'infinity') w group by 1 order by 1 desc;
$$;

create or replace function public.my_year(p_year integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select w.title_id, extract(month from w.day)::integer as month, count(*) as times, count(*) filter (where w.again) as again, min(w.day) as first
    from private.my_watches(make_date(p_year, 1, 1), make_date(p_year + 1, 1, 1)) w group by 1, 2)
  select jsonb_build_object(
    'reviews', (select count(*) from public.reviews r where r.user_id = (select auth.uid()) and r.status = 'visible' and r.deleted_at is null
      and r.created_at >= make_timestamptz(p_year, 1, 1, 0, 0, 0, 'UTC') and r.created_at < make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'UTC')),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('type', t.media_type, 'id', t.tmdb_id, 'name', t.name, 'poster', t.poster_path, 'year', t.year, 'month', m.month, 'times', m.times, 'again', m.again, 'first', m.first,
      'minutes', t.minutes, 'kinds', t.kinds, 'makers', t.makers, 'known', coalesce(t.facts_at > now() - interval '90 days', false),
      'rating', (select round(avg(g.value), 1) from public.ratings g where g.user_id = (select auth.uid()) and g.title_id = t.id)) order by m.first, t.id), '[]')
      from mine m join public.titles t on t.id = m.title_id));
$$;

-- "This year" on a profile now goes by when it was watched.
create or replace function public.public_profile(p_username text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with p as (select x.*, x.id = (select auth.uid()) as mine from public.profiles x where x.username = p_username and x.deleted_at is null)
  select jsonb_build_object('username', p.username, 'colour', p.colour, 'picture', (select poster_path from public.titles where id = p.picture_title),
    'joined', p.created_at, 'staff', p.role <> 'member', 'mine', coalesce(p.mine, false), 'shows_seen', p.show_seen,
    'reviews', (select count(*) from public.reviews r where r.user_id = p.id and r.status = 'visible' and r.deleted_at is null),
    'favourites', (select coalesce(jsonb_agg(jsonb_build_object('type', t.media_type, 'id', t.tmdb_id, 'name', t.name, 'poster', t.poster_path, 'year', t.year) order by f.added_at), '[]')
      from public.favourites f join public.titles t on t.id = f.title_id where f.user_id = p.id),
    'stats', case when p.show_seen or p.mine then (select jsonb_build_object(
        'films', count(*) filter (where s.media_type = 'movie'), 'shows', count(distinct s.title_id) filter (where s.media_type = 'tv'),
        'episodes', count(*) filter (where s.media_type = 'tv'),
        'films_this_year', count(*) filter (where s.media_type = 'movie' and s.watched_on >= date_trunc('year', private.today())::date),
        'average', (select round(avg(g.value), 1) from public.ratings g where g.user_id = p.id)) from public.seen s where s.user_id = p.id) end)
  from p;
$$;

-- An item can also bring the days it was watched again.
create or replace function public.import_titles(p_user uuid, p_items jsonb) returns table (seen integer, rated integer, wanted integer)
language plpgsql security definer set search_path = '' as $$
declare v_seen integer; v_rated integer; v_wanted integer;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if jsonb_array_length(p_items) > 200 then raise exception 'too_many'; end if;
  perform 1 from public.profiles where id = p_user for update; -- one batch at a time, so the want list limit holds

  create temp table if not exists pg_temp.incoming (type public.media_type, id integer, name text, poster text, year integer, want boolean, seen_on date, rating integer, season integer, episode integer, again date[]) on commit drop;
  truncate pg_temp.incoming;
  insert into pg_temp.incoming select * from jsonb_to_recordset(p_items)
    as x (type public.media_type, id integer, name text, poster text, year integer, want boolean, seen_on date, rating integer, season integer, episode integer, again date[]);

  insert into public.titles as t (media_type, tmdb_id, name, poster_path, year)
  select distinct on (i.type, i.id) i.type, i.id, i.name, i.poster, i.year from pg_temp.incoming i
  on conflict (media_type, tmdb_id) do nothing;

  with added as (
    insert into public.seen (user_id, title_id, media_type, season_number, episode_number, seen_at, watched_on)
    select p_user, t.id, t.media_type, i.season, i.episode, case when min(i.seen_on) is null then now() else least(greatest(min(i.seen_on), '1900-01-01'::date) + interval '12 hours', now()) end,
      case when min(i.seen_on) is not null then least(greatest(min(i.seen_on), '1900-01-01'::date), private.today()) end -- greatest() skips nulls, so no date would have become 1900
    from pg_temp.incoming i join public.titles t on t.media_type = i.type and t.tmdb_id = i.id where not i.want
    group by t.id, i.season, i.episode on conflict do nothing returning id, title_id, season_number, episode_number, watched_on),
  more as (
    insert into public.rewatches (seen_id, watched_on)
    select a.id, d from added a join public.titles t on t.id = a.title_id
      join pg_temp.incoming i on i.type = t.media_type and i.id = t.tmdb_id and i.season is not distinct from a.season_number and i.episode is not distinct from a.episode_number
      cross join lateral unnest(i.again[1:100]) d
    where not i.want and d between '1900-01-01' and private.today() and d is distinct from a.watched_on on conflict do nothing)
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

create function private.dates_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('watched_on', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', t.name, 'season', s.season_number, 'episode', s.episode_number, 'day', s.watched_on,
      'again', (select jsonb_agg(r.watched_on order by r.watched_on) from public.rewatches r where r.seen_id = s.id))) order by s.id), '[]')
    from public.seen s join public.titles t on t.id = s.title_id where s.user_id = auth.uid()));
$$;
create or replace function public.my_data() returns jsonb
language sql stable security definer set search_path = '' as $$ select private.base_data() || private.extra_data() || private.bell_data() || private.people_data() || private.dates_data(); $$;

-- Access --------------------------------------------------------------

alter table public.rewatches enable row level security;
revoke all on public.rewatches from anon, authenticated, service_role;
grant select on public.rewatches to service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.mark_seen(uuid, public.media_type, integer, text, text, integer, integer, integer[], date), public.change_dates(uuid, public.media_type, integer, integer, text, date),
  public.my_dates(public.media_type, integer, integer), public.my_diary(date) from public, anon, authenticated, service_role;
grant execute on function public.mark_seen(uuid, public.media_type, integer, text, text, integer, integer, integer[], date), public.change_dates(uuid, public.media_type, integer, integer, text, date) to service_role;
grant execute on function public.my_dates(public.media_type, integer, integer), public.my_diary(date) to authenticated;
