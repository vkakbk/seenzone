-- Public profile pages, favourites, and a private "want to watch" list.

alter table public.profiles
  add column colour smallint not null default 0 check (colour between 0 and 7),
  add column picture_title bigint references public.titles (id) on delete restrict, -- a favourite's poster stands in for a photo, so there are no uploads to police
  add column show_seen boolean not null default false;
create index profiles_picture_idx on public.profiles (picture_title);

create table public.favourites (
  user_id uuid not null references public.profiles (id) on delete restrict,
  title_id bigint not null references public.titles (id) on delete restrict,
  added_at timestamptz not null default now(),
  primary key (user_id, title_id)
);
create index favourites_title_idx on public.favourites (title_id);

create table public.want_list (
  user_id uuid not null references public.profiles (id) on delete restrict,
  title_id bigint not null references public.titles (id) on delete restrict,
  added_at timestamptz not null default now(),
  primary key (user_id, title_id)
);
create index want_list_title_idx on public.want_list (title_id);

-- Keeping the lists in step ------------------------------------------

create function private.seen_so_not_wanted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.want_list where user_id = new.user_id and title_id = new.title_id;
  return null;
end $$;
create trigger seen_so_not_wanted after insert on public.seen for each row execute function private.seen_so_not_wanted();

create or replace function private.drop_unseen_ratings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.ratings r where r.user_id = old.user_id and r.title_id = old.title_id and r.season_number is not distinct from old.season_number
    and not exists (select 1 from public.seen s where s.user_id = old.user_id and s.title_id = old.title_id and s.season_number is not distinct from old.season_number);
  if not exists (select 1 from public.seen s where s.user_id = old.user_id and s.title_id = old.title_id) then
    delete from public.favourites f where f.user_id = old.user_id and f.title_id = old.title_id;
    update public.profiles set picture_title = null where id = old.user_id and picture_title = old.title_id;
  end if;
  return null;
end $$;

-- Whatever else an account owns goes when it's deleted.
create function private.erase_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.favourites where user_id = new.id;
  delete from public.want_list where user_id = new.id;
  new.colour := 0; new.picture_title := null; new.show_seen := false;
  return new;
end $$;
create trigger erase_profile before update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_profile();

-- Writing (server only) ----------------------------------------------

create function public.set_want(p_user uuid, p_type public.media_type, p_tmdb_id integer, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select id into v_title from public.titles where media_type = p_type and tmdb_id = p_tmdb_id;
  if not p_on then delete from public.want_list where user_id = p_user and title_id = v_title; return; end if;
  if v_title is null then raise exception 'not_found'; end if;
  if exists (select 1 from public.seen where user_id = p_user and title_id = v_title) then raise exception 'already_seen'; end if;
  perform private.spend(p_user, 'want', 120, interval '10 minutes');
  if (select count(*) from public.want_list where user_id = p_user) >= 2000 then raise exception 'list_full'; end if;
  insert into public.want_list (user_id, title_id) values (p_user, v_title) on conflict do nothing;
end $$;

create function public.set_favourite(p_user uuid, p_type public.media_type, p_tmdb_id integer, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  perform 1 from public.profiles where id = p_user for update; -- one at a time, so the limit holds
  select id into v_title from public.titles where media_type = p_type and tmdb_id = p_tmdb_id;
  if not p_on then
    delete from public.favourites where user_id = p_user and title_id = v_title;
    update public.profiles set picture_title = null where id = p_user and picture_title = v_title;
    return;
  end if;
  if not exists (select 1 from public.seen where user_id = p_user and title_id = v_title) then raise exception 'not_seen'; end if;
  if (select count(*) from public.favourites where user_id = p_user and title_id <> v_title) >= 6 then raise exception 'six_favourites'; end if;
  insert into public.favourites (user_id, title_id) values (p_user, v_title) on conflict do nothing;
end $$;

create function public.save_profile(p_user uuid, p_colour integer, p_type public.media_type, p_tmdb_id integer, p_show_seen boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  if p_tmdb_id is not null then
    select f.title_id into v_title from public.favourites f join public.titles t on t.id = f.title_id
    where f.user_id = p_user and t.media_type = p_type and t.tmdb_id = p_tmdb_id;
    if v_title is null then raise exception 'not_found'; end if;
  end if;
  update public.profiles set colour = p_colour, picture_title = v_title, show_seen = p_show_seen where id = p_user and deleted_at is null;
end $$;

-- Reading -------------------------------------------------------------

create function public.my_wants() returns table (media_type public.media_type, tmdb_id integer)
language sql stable security definer set search_path = '' as $$
  select t.media_type, t.tmdb_id from public.want_list w join public.titles t on t.id = w.title_id where w.user_id = (select auth.uid());
$$;

create function public.my_want_list(p_limit integer, p_offset integer)
returns table (media_type public.media_type, tmdb_id integer, name text, poster_path text, year integer)
language sql stable security definer set search_path = '' as $$
  select t.media_type, t.tmdb_id, t.name, t.poster_path, t.year from public.want_list w join public.titles t on t.id = w.title_id
  where w.user_id = (select auth.uid()) order by w.added_at desc, t.id desc limit least(p_limit, 100) offset p_offset;
$$;

create function public.is_favourite(p_type public.media_type, p_tmdb_id integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.favourites f join public.titles t on t.id = f.title_id
    where f.user_id = (select auth.uid()) and t.media_type = p_type and t.tmdb_id = p_tmdb_id);
$$;

-- What anyone may see. Numbers that come from the seen list are left out unless the person shows it.
create function public.public_profile(p_username text) returns jsonb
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
        'films_this_year', count(*) filter (where s.media_type = 'movie' and s.seen_at >= date_trunc('year', now())),
        'average', (select round(avg(g.value), 1) from public.ratings g where g.user_id = p.id)) from public.seen s where s.user_id = p.id) end)
  from p;
$$;

create function public.profile_reviews(p_username text, p_limit integer, p_offset integer)
returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, poster_path text, season_number integer, body text, spoiler boolean,
  created_at timestamptz, edited boolean, rating integer, total bigint)
language sql stable security definer set search_path = '' as $$
  select r.id, t.media_type, t.tmdb_id, t.name, t.poster_path, r.season_number, r.body, r.spoiler, r.created_at, r.edited_at is not null,
    (select g.value::integer from public.ratings g where g.user_id = r.user_id and g.title_id = r.title_id and g.season_number is not distinct from r.season_number), count(*) over ()
  from public.reviews r join public.titles t on t.id = r.title_id join public.profiles p on p.id = r.user_id
  where p.username = p_username and p.deleted_at is null and r.status = 'visible' and r.deleted_at is null
  order by r.created_at desc, r.id desc limit least(p_limit, 50) offset p_offset;
$$;

create function public.profile_seen(p_username text, p_limit integer, p_offset integer)
returns table (media_type public.media_type, tmdb_id integer, name text, poster_path text, year integer, rating numeric)
language sql stable security definer set search_path = '' as $$
  select t.media_type, t.tmdb_id, t.name, t.poster_path, t.year, (select round(avg(g.value), 1) from public.ratings g where g.user_id = p.id and g.title_id = t.id)
  from public.profiles p join public.seen s on s.user_id = p.id join public.titles t on t.id = s.title_id
  where p.username = p_username and p.deleted_at is null and (p.show_seen or p.id = (select auth.uid()))
  group by t.id, p.id order by max(s.seen_at) desc, t.id desc limit least(p_limit, 100) offset p_offset;
$$;

drop function public.list_reviews(public.media_type, integer, integer, text, integer, integer);
create function public.list_reviews(
  p_type public.media_type, p_tmdb_id integer, p_season integer, p_sort text, p_limit integer, p_offset integer
) returns table (id bigint, username text, colour smallint, picture text, body text, spoiler boolean, created_at timestamptz, edited boolean,
  score integer, frozen boolean, my_vote integer, mine boolean, rating integer, total bigint)
language sql stable security definer set search_path = '' as $$
  with found as (
    select r.*, p.username, p.colour, p.picture_title, case when r.votes_frozen_at is null then private.score(r.id) end as score
    from public.reviews r
    join public.titles t on t.id = r.title_id
    join public.profiles p on p.id = r.user_id
    where t.media_type = p_type and t.tmdb_id = p_tmdb_id and r.season_number is not distinct from p_season
      and r.status = 'visible' and r.deleted_at is null and p.deleted_at is null
  )
  select f.id, f.username, f.colour, (select poster_path from public.titles where id = f.picture_title), f.body, f.spoiler, f.created_at, f.edited_at is not null, f.score,
    f.votes_frozen_at is not null, coalesce(v.value, 0)::integer, f.user_id is not distinct from (select auth.uid()),
    (select g.value::integer from public.ratings g where g.user_id = f.user_id and g.title_id = f.title_id and g.season_number is not distinct from f.season_number),
    count(*) over ()
  from found f left join public.review_votes v on v.review_id = f.id and v.user_id = (select auth.uid())
  order by case when p_sort = 'new' then null else coalesce(f.score, 0) end desc nulls last, f.created_at desc, f.id desc
  limit least(p_limit, 50) offset p_offset;
$$;

-- Your copy: later additions go in extra_data, so the long one stays put.
alter function public.my_data() set schema private;
alter function private.my_data() rename to base_data;
create function private.extra_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('colour', p.colour, 'shows_what_you_have_seen', p.show_seen, 'picture_from', t.name) from public.profiles p left join public.titles t on t.id = p.picture_title where p.id = auth.uid()),
    'favourites', (select coalesce(jsonb_agg(t.name order by f.added_at), '[]') from public.favourites f join public.titles t on t.id = f.title_id where f.user_id = auth.uid()),
    'want_to_watch', (select coalesce(jsonb_agg(jsonb_build_object('title', t.name, 'added', w.added_at) order by w.added_at), '[]') from public.want_list w join public.titles t on t.id = w.title_id where w.user_id = auth.uid()));
$$;
create function public.my_data() returns jsonb
language sql stable security definer set search_path = '' as $$ select private.base_data() || private.extra_data(); $$;

-- Access --------------------------------------------------------------

alter table public.favourites enable row level security;
alter table public.want_list enable row level security;
revoke all on public.favourites, public.want_list from anon, authenticated, service_role;
grant select on public.favourites, public.want_list to service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.set_want(uuid, public.media_type, integer, boolean), public.set_favourite(uuid, public.media_type, integer, boolean),
  public.save_profile(uuid, integer, public.media_type, integer, boolean), public.my_wants(), public.my_want_list(integer, integer), public.is_favourite(public.media_type, integer),
  public.public_profile(text), public.profile_reviews(text, integer, integer), public.profile_seen(text, integer, integer), public.my_data(),
  public.list_reviews(public.media_type, integer, integer, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.set_want(uuid, public.media_type, integer, boolean), public.set_favourite(uuid, public.media_type, integer, boolean),
  public.save_profile(uuid, integer, public.media_type, integer, boolean) to service_role;
grant execute on function public.my_wants(), public.my_want_list(integer, integer), public.is_favourite(public.media_type, integer), public.my_data() to authenticated;
grant execute on function public.public_profile(text), public.profile_reviews(text, integer, integer), public.profile_seen(text, integer, integer),
  public.list_reviews(public.media_type, integer, integer, text, integer, integer) to anon, authenticated;
