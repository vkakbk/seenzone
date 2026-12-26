-- How far you've read in each room, so it can open where you left off.

create table public.room_reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  room_id bigint not null references public.rooms (id) on delete cascade,
  last_id bigint not null,
  at timestamptz not null default now(),
  primary key (user_id, room_id)
);
create index room_reads_room_idx on public.room_reads (room_id);

create function public.read_room(p_room bigint, p_last bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_last bigint;
begin
  if not private.can_read_room(auth.uid(), p_room) then raise exception 'blocked'; end if;
  -- Never past what's really there, or later messages would count as read.
  select max(m.id) into v_last from public.messages m where m.room_id = p_room and m.id <= p_last;
  insert into public.room_reads (user_id, room_id, last_id) values (auth.uid(), p_room, coalesce(v_last, 0))
  on conflict (user_id, room_id) do update set last_id = greatest(room_reads.last_id, excluded.last_id), at = now();
end $$;

create function private.unread_in(p_user uuid, p_room bigint, p_last bigint) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from (select 1 from public.messages m where m.room_id = p_room and m.id > p_last and m.status = 'visible' and m.user_id <> p_user
    and not exists (select 1 from public.user_blocks b where b.user_id = p_user and b.blocked_id = m.user_id) limit 100) x;
$$;

-- Open rooms you've been in, the ones with something new first.
create function public.rooms_been() returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, poster_path text, season_number integer, episode_number integer, unread integer, last_message timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.media_type, t.tmdb_id, t.name, t.poster_path, r.season_number, r.episode_number, u.n, l.at
  from public.room_reads d join public.rooms r on r.id = d.room_id join public.titles t on t.id = r.title_id
  cross join lateral (select private.unread_in(d.user_id, r.id, d.last_id) as n) u
  left join lateral (select m.created_at as at from public.messages m where m.room_id = r.id and m.status = 'visible' order by m.id desc limit 1) l on true
  where d.user_id = (select auth.uid()) and private.room_state(r) = 'open' and private.can_read_room(d.user_id, r.id)
  order by (u.n > 0) desc, coalesce(l.at, r.opened_at) desc nulls last limit 12;
$$;

create function private.erase_reads() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.room_reads where user_id = new.id;
  return null;
end $$;
create trigger erase_reads after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_reads();
create function private.reads_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rooms_you_have_read', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('room', t.name, 'season', r.season_number, 'episode', r.episode_number, 'last_time', d.at)) order by d.at), '[]')
    from public.room_reads d join public.rooms r on r.id = d.room_id join public.titles t on t.id = r.title_id where d.user_id = auth.uid()));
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

select pg_temp.edit('public.my_data()', false, 'private.stars_data()', 'private.stars_data() || private.reads_data()');
select pg_temp.edit('public.room_info(bigint)', true, 'seen boolean)', 'seen boolean, last_read bigint, unread integer)',
  E'private.has_seen_room(auth.uid(), r)\n  from public.rooms r join public.titles t on t.id = r.title_id', E'private.has_seen_room(auth.uid(), r), d.last_id, case when d.last_id is not null then private.unread_in(auth.uid(), r.id, d.last_id) else 0 end\n  from public.rooms r join public.titles t on t.id = r.title_id left join public.room_reads d on d.room_id = r.id and d.user_id = auth.uid()');

alter table public.room_reads enable row level security;
revoke all on public.room_reads from anon, authenticated, service_role;
grant select on public.room_reads to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.read_room(bigint, bigint), public.rooms_been(), public.room_info(bigint) from public, anon, authenticated, service_role;
grant execute on function public.read_room(bigint, bigint), public.rooms_been(), public.room_info(bigint) to authenticated;
