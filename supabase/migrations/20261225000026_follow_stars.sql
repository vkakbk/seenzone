-- Following actors, directors and other film people, and hearing when something new is coming.

create table public.stars (
  id integer primary key check (id > 0), -- TMDB's number
  name text not null check (length(name) between 1 and 200),
  photo text,
  checked_at timestamptz not null default now(),
  tried_at timestamptz
);
create index stars_checked_idx on public.stars (checked_at);
create table public.star_follows (
  user_id uuid not null references public.profiles (id) on delete cascade,
  star_id integer not null references public.stars (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (user_id, star_id)
);
create index star_follows_star_idx on public.star_follows (star_id);
/* Only what's coming or just out. That's enough to tell what's new. */
create table public.star_works (
  id bigint generated always as identity primary key,
  star_id integer not null references public.stars (id) on delete cascade,
  media_type public.media_type not null,
  tmdb_id integer not null,
  name text not null,
  poster_path text,
  released date,
  out_told boolean not null default false,
  listed_at timestamptz not null default now(),
  unique (star_id, media_type, tmdb_id)
);

alter table private.notices add column work_id bigint references public.star_works (id) on delete cascade;
create index notices_work_idx on private.notices (work_id);
alter table private.notices drop constraint one_notice_each;
alter table private.notices add constraint one_notice_each unique nulls not distinct (user_id, kind, message_id, review_id, list_id, actor_id, night_id, reply_id, work_id);
alter table private.notices drop constraint notices_kind_check;
alter table private.notices add constraint notices_kind_check check (kind in ('reply', 'mention', 'review_reply', 'review_removed', 'review_ok', 'follow', 'list_removed', 'list_ok', 'list_invite', 'list_join', 'match_ask', 'match_yes', 'taste_ask', 'taste_yes', 'night_new', 'night_off', 'star_new', 'star_out'));

/* Saves what TMDB says now and rings for what changed. The first time there's nothing to compare with, so nobody hears about old news. */
create function private.save_star(p_star jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id integer := (p_star ->> 'id')::integer; v_first boolean; v_new bigint[];
begin
  if coalesce((p_star ->> 'gone')::boolean, false) then
    update public.stars set photo = null, checked_at = now(), tried_at = null where id = v_id;
    delete from public.star_works where star_id = v_id;
    return;
  end if;
  v_first := not exists (select 1 from public.stars where id = v_id);
  insert into public.stars (id, name, photo) values (v_id, left(p_star ->> 'name', 200), p_star ->> 'photo')
  on conflict (id) do update set name = excluded.name, photo = excluded.photo, checked_at = now(), tried_at = null;
  with listed as (
    insert into public.star_works as w (star_id, media_type, tmdb_id, name, poster_path, released, out_told)
    select v_id, x.type, x.id, x.name, x.poster, x.date, v_first and coalesce(x.date <= private.today(), false)
    from jsonb_to_recordset(p_star -> 'works') as x (type public.media_type, id integer, name text, poster text, date date)
    on conflict (star_id, media_type, tmdb_id) do update set name = excluded.name, poster_path = excluded.poster_path, released = excluded.released, listed_at = now()
    returning w.id, w.released, xmax = 0 as added)
  select array_agg(id) into v_new from listed where added and not v_first and (released is null or released > private.today());
  insert into private.notices (user_id, kind, work_id)
  select f.user_id, 'star_new', w from public.star_follows f cross join unnest(v_new[1:5]) w where f.star_id = v_id on conflict do nothing;
  with told as (update public.star_works set out_told = true where star_id = v_id and not out_told and released <= private.today() returning id, released)
  insert into private.notices (user_id, kind, work_id)
  select f.user_id, 'star_out', t.id from public.star_follows f cross join told t where f.star_id = v_id and t.released > private.today() - 30 on conflict do nothing;
  -- TMDB sometimes leaves something out for a day. Only forget it after two weeks, or it would ring again as new.
  delete from public.star_works where star_id = v_id and (listed_at < now() - interval '14 days' or released < private.today() - 60);
end $$;

create function public.follow_star(p_user uuid, p_star jsonb, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id integer := (p_star ->> 'id')::integer;
begin
  if not p_on then
    delete from public.star_follows where user_id = p_user and star_id = v_id;
    delete from private.notices n using public.star_works w where w.id = n.work_id and w.star_id = v_id and n.user_id = p_user;
    return;
  end if;
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  perform private.spend(p_user, 'star', 60, interval '1 hour');
  if (select count(*) from public.star_follows where user_id = p_user) >= 200 then raise exception 'stars_full'; end if;
  perform private.save_star(p_star);
  insert into public.star_follows (user_id, star_id) values (p_user, v_id) on conflict do nothing;
end $$;

/* The next few to check, once a day each. People nobody follows any more are dropped. */
create function public.stale_stars(p_limit integer) returns setof integer
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.stars s where s.checked_at < now() - interval '1 day' and not exists (select 1 from public.star_follows where star_id = s.id);
  return query update public.stars s set tried_at = now()
    where s.id in (select x.id from public.stars x where x.checked_at < now() - interval '1 day' and (x.tried_at is null or x.tried_at < now() - interval '1 hour')
      order by x.checked_at limit least(p_limit, 100) for update skip locked) returning s.id;
end $$;
create function public.refresh_star(p_star jsonb) returns void
language sql security definer set search_path = '' as $$ select private.save_star(p_star) where exists (select 1 from public.stars where id = (p_star ->> 'id')::integer) $$;

create function public.my_stars() returns table (id integer, name text, photo text, coming jsonb)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.photo, (select coalesce(jsonb_agg(jsonb_build_object('type', w.media_type, 'id', w.tmdb_id, 'name', w.name, 'poster', w.poster_path, 'date', w.released) order by w.released nulls last, w.id), '[]')
    from public.star_works w where w.star_id = s.id and (w.released is null or w.released > private.today()))
  from public.star_follows f join public.stars s on s.id = f.star_id where f.user_id = (select auth.uid()) order by f.at desc;
$$;
create function public.follows_star(p_id integer) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.star_follows where user_id = (select auth.uid()) and star_id = p_id) $$;

create function private.bell_stars(p_user uuid) returns table (kind text, at timestamptz, unread boolean, who text, title text, season integer, episode integer, room_id bigint, words text)
language sql stable security definer set search_path = '' as $$
  select n.kind, n.at, n.seen_at is null, s.name, w.name, null::integer, null::integer, w.tmdb_id::bigint, w.media_type::text
  from private.notices n join public.star_works w on w.id = n.work_id join public.stars s on s.id = w.star_id where n.user_id = p_user and n.at > now() - interval '60 days';
$$;
create or replace function pg_temp.edit(p_fn regprocedure, p_drop boolean, variadic p_pairs text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); i integer;
begin
  for i in 1 .. cardinality(p_pairs) by 2 loop
    if strpos(d, p_pairs[i]) = 0 then raise exception '% has no: %', p_fn, p_pairs[i]; end if;
    d := replace(d, p_pairs[i], p_pairs[i + 1]);
  end loop;
  if p_drop then execute 'drop function ' || p_fn; end if;
  execute d;
end $$;
select pg_temp.edit('private.bell(uuid)', false, '  select * from private.bell_replies(p_user)', '  select * from private.bell_replies(p_user)' || E'\n  union all\n  select * from private.bell_stars(p_user)');

create function private.erase_stars() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.star_follows where user_id = new.id;
  return null;
end $$;
create trigger erase_stars after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_stars();
create function private.stars_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('actors_and_directors_you_follow', (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'since', f.at) order by f.at), '[]') from public.star_follows f join public.stars s on s.id = f.star_id where f.user_id = auth.uid()));
$$;
select pg_temp.edit('public.my_data()', false, 'private.replies_data()', 'private.replies_data() || private.stars_data()');

alter table public.stars enable row level security;
alter table public.star_follows enable row level security;
alter table public.star_works enable row level security;
revoke all on public.stars, public.star_follows, public.star_works from anon, authenticated, service_role;
grant select on public.stars, public.star_follows, public.star_works to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.follow_star(uuid, jsonb, boolean), public.stale_stars(integer), public.refresh_star(jsonb), public.my_stars(), public.follows_star(integer) from public, anon, authenticated;
grant execute on function public.follow_star(uuid, jsonb, boolean), public.stale_stars(integer), public.refresh_star(jsonb) to service_role;
grant execute on function public.my_stars(), public.follows_star(integer) to authenticated;
