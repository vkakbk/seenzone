-- Room nights: a time to talk about something together. If enough people say they're coming, the room opens for it.

alter table public.moderation_settings add column nights_to_open integer not null default 5 check (nights_to_open > 0);

create table public.nights (
  id bigint generated always as identity primary key,
  room_id bigint not null references public.rooms (id) on delete cascade,
  planned_by uuid references public.profiles (id) on delete set null,
  starts_at timestamptz not null,
  called_off_at timestamptz,
  created_at timestamptz not null default now()
);
create index nights_room_idx on public.nights (room_id, starts_at);
create index nights_start_idx on public.nights (starts_at) where called_off_at is null;
create index nights_planner_idx on public.nights (planned_by);
create table public.night_going (
  night_id bigint not null references public.nights (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  told_at timestamptz, -- when they saw the reminder
  primary key (night_id, user_id)
);
create index night_going_user_idx on public.night_going (user_id);
create trigger audit_nights after update or delete on public.nights for each row execute function private.write_audit();

alter table private.notices add column night_id bigint references public.nights (id) on delete cascade;
create index notices_night_idx on private.notices (night_id);
alter table private.notices drop constraint one_notice_each;
alter table private.notices add constraint one_notice_each unique nulls not distinct (user_id, kind, message_id, review_id, list_id, actor_id, night_id);
alter table private.notices drop constraint notices_kind_check;
alter table private.notices add constraint notices_kind_check check (kind in ('reply', 'review_removed', 'review_ok', 'follow', 'list_removed', 'list_ok', 'match_ask', 'match_yes', 'night_new', 'night_off'));

-- A night lasts three hours.
create function private.night_on(p_room bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.nights n where n.room_id = p_room and n.called_off_at is null and n.starts_at <= now() and n.starts_at > now() - interval '3 hours'
    and (select count(*) from public.night_going g where g.night_id = n.id) >= (select s.nights_to_open from public.moderation_settings s));
$$;

-- Opening for a night needs no timer either: it's worked out here, and made real when the first person walks in.
create or replace function private.room_state(r public.rooms) returns public.room_status
language sql stable security definer set search_path = '' as $$
  select case
    when not s.rooms_enabled then 'closed'::public.room_status
    when r.status in ('locked', 'closed') then r.status
    when r.status = 'open' and greatest(r.opened_at,
        (select m.created_at from public.messages m where m.room_id = r.id order by m.id desc limit 1))
      >= now() - make_interval(hours => s.quiet_hours) then 'open'
    when private.night_on(r.id) then 'open'
    when r.status = 'open' then 'quiet'
    else r.status end
  from public.moderation_settings s;
$$;

create function public.plan_night(p_user uuid, p_type public.media_type, p_tmdb_id integer, p_season integer, p_episode integer, p_at timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; v_night bigint;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if exists (select 1 from public.mutes u where u.user_id = p_user and u.until > now()) then raise exception 'muted'; end if;
  if p_at is null or p_at < now() + interval '25 minutes' or p_at > now() + interval '31 days' then raise exception 'bad_time'; end if;
  if not exists (select 1 from public.seen s join public.titles t on t.id = s.title_id where s.user_id = p_user and t.media_type = p_type and t.tmdb_id = p_tmdb_id
      and s.season_number is not distinct from p_season and s.episode_number is not distinct from p_episode) then raise exception 'not_seen'; end if;
  r := private.find_or_make_room(p_type, p_tmdb_id, p_season, p_episode); -- held, so two people planning at once queue up
  if private.room_state(r) in ('locked', 'closed') then raise exception 'room_closed'; end if;
  if exists (select 1 from public.nights n where n.room_id = r.id and n.called_off_at is null and n.starts_at > p_at - interval '3 hours' and n.starts_at < p_at + interval '3 hours') then raise exception 'night_clash'; end if;
  if (select count(*) from public.nights n where n.room_id = r.id and n.called_off_at is null and n.starts_at > now()) >= 3 then raise exception 'nights_full'; end if;
  perform private.spend(p_user, 'night', 3, interval '1 day');
  insert into public.nights (room_id, planned_by, starts_at) values (r.id, p_user, date_trunc('minute', p_at)) returning id into v_night;
  insert into public.night_going (night_id, user_id, told_at) values (v_night, p_user, case when p_at < now() + interval '1 hour' then now() end);
  -- People already waiting for this room hear about it.
  if private.room_state(r) <> 'open' then
    insert into private.notices (user_id, kind, night_id) select a.user_id, 'night_new', v_night from public.room_asks a where a.room_id = r.id and a.user_id <> p_user on conflict do nothing;
  end if;
  return v_night;
end $$;

create function public.join_night(p_user uuid, p_night bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.nights;
begin
  select * into n from public.nights where id = p_night and called_off_at is null and starts_at > now() - interval '3 hours';
  if n.id is null then raise exception 'not_found'; end if;
  if not p_on then delete from public.night_going where night_id = p_night and user_id = p_user; return; end if;
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if (select r.status from public.rooms r where r.id = n.room_id) in ('locked', 'closed') then raise exception 'room_closed'; end if;
  perform private.spend(p_user, 'join_night', 60, interval '1 hour');
  -- No reminder needed when it starts within the hour: they've just seen it.
  insert into public.night_going (night_id, user_id, told_at) values (p_night, p_user, case when n.starts_at < now() + interval '1 hour' then now() end) on conflict do nothing;
end $$;

create function public.call_off_night(p_night bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.nights;
begin
  select * into n from public.nights where id = p_night and called_off_at is null and starts_at > now() for update;
  if n.id is null then raise exception 'not_found'; end if;
  if n.planned_by is distinct from auth.uid() and not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  update public.nights set called_off_at = now() where id = p_night;
  delete from private.notices where night_id = p_night;
  insert into private.notices (user_id, kind, night_id) select g.user_id, 'night_off', p_night from public.night_going g where g.night_id = p_night and g.user_id <> auth.uid() on conflict do nothing;
end $$;

create function public.list_nights(p_type public.media_type default null, p_tmdb_id integer default null, p_season integer default null, p_room bigint default null)
returns table (id bigint, room_id bigint, media_type public.media_type, tmdb_id integer, title text, poster_path text, season_number integer, episode_number integer, starts_at timestamptz,
  state public.room_status, going bigint, needed integer, coming boolean, planner boolean, seen boolean)
language sql stable security definer set search_path = '' as $$
  select n.id, r.id, r.media_type, t.tmdb_id, t.name, t.poster_path, r.season_number, r.episode_number, n.starts_at, x.state,
    (select count(*) from public.night_going g where g.night_id = n.id), s.nights_to_open,
    exists (select 1 from public.night_going g where g.night_id = n.id and g.user_id = (select auth.uid())), n.planned_by is not distinct from (select auth.uid()) and n.planned_by is not null,
    private.has_seen_room((select auth.uid()), r)
  from public.nights n join public.rooms r on r.id = n.room_id join public.titles t on t.id = r.title_id cross join public.moderation_settings s
  cross join lateral (select private.room_state(r) as state) x
  where n.called_off_at is null and n.starts_at > now() - interval '3 hours' and x.state not in ('locked', 'closed')
    and (p_room is null or r.id = p_room) and (p_tmdb_id is null or (t.media_type = p_type and t.tmdb_id = p_tmdb_id and r.season_number is not distinct from p_season))
  order by n.starts_at, n.id limit 60;
$$;

-- Coming in ------------------------------------------------------------

create or replace function public.room_info(p_room bigint) returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, season_number integer, episode_number integer, state public.room_status, slow_seconds integer, can_read boolean, muted_until timestamptz, blocked text[], people_here bigint, seen boolean)
language plpgsql security definer set search_path = '' as $$
declare v_new boolean;
begin
  -- A night has begun, and this is the first person through the door.
  if private.night_on(p_room) and exists (select 1 from public.rooms r where r.id = p_room and private.room_state(r) = 'open' and (r.status <> 'open'
      or greatest(r.opened_at, (select max(m.created_at) from public.messages m where m.room_id = r.id)) < now() - (select make_interval(hours => s.quiet_hours) from public.moderation_settings s))) then
    perform private.open_now(p_room);
  end if;
  if private.can_read_room(auth.uid(), p_room) then
    update public.room_asks a set told_at = now() where a.room_id = p_room and a.user_id = auth.uid() and a.told_at is null;
    update public.night_going g set told_at = now() from public.nights n where n.id = g.night_id and n.room_id = p_room and g.user_id = auth.uid() and g.told_at is null and n.starts_at < now() + interval '1 hour';
    delete from private.room_presence x where x.at < now() - interval '10 minutes';
    v_new := not exists (select 1 from private.room_presence x where x.room_id = p_room and x.user_id = auth.uid() and x.at > now() - interval '75 seconds');
    insert into private.room_presence (room_id, user_id) values (p_room, auth.uid()) on conflict (room_id, user_id) do update set at = now();
    if v_new then
      perform private.tell_room(p_room, 'people', jsonb_build_object('n', (select count(*) from private.room_presence x where x.room_id = p_room and x.at > now() - interval '75 seconds')));
    end if;
  end if;
  return query
  select r.id, r.media_type, t.tmdb_id, t.name, r.season_number, r.episode_number, private.room_state(r), r.slow_seconds,
    private.can_read_room(auth.uid(), r.id),
    (select max(m.until) from public.mutes m where m.user_id = auth.uid() and m.until > now()),
    (select coalesce(array_agg(p.username), '{}') from public.user_blocks b join public.profiles p on p.id = b.blocked_id where b.user_id = auth.uid()),
    (select count(*) from private.room_presence x where x.room_id = r.id and x.at > now() - interval '75 seconds'),
    private.has_seen_room(auth.uid(), r)
  from public.rooms r join public.titles t on t.id = r.title_id where r.id = p_room and r.status <> 'gathering';
end $$;

create or replace function public.open_rooms() returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, poster_path text, season_number integer, episode_number integer, last_message timestamptz, people_today bigint, messages_today bigint)
language sql stable security definer set search_path = '' as $$
  select r.id, r.media_type, t.tmdb_id, t.name, t.poster_path, r.season_number, r.episode_number, l.at, d.people, d.messages
  from public.rooms r join public.titles t on t.id = r.title_id
  left join lateral (select m.created_at as at from public.messages m where m.room_id = r.id and m.status = 'visible' order by m.id desc limit 1) l on true
  cross join lateral (select count(distinct m.user_id) as people, count(*) as messages from public.messages m
    where m.room_id = r.id and m.status = 'visible' and m.created_at > now() - interval '1 day') d
  where (r.status = 'open' or r.id in (select n.room_id from public.nights n where n.called_off_at is null and n.starts_at between now() - interval '3 hours' and now())) and private.room_state(r) = 'open'
  -- People first, so one person can't talk a room to the top.
  order by d.people desc, d.messages desc, coalesce(l.at, r.opened_at) desc nulls last limit 60;
$$;

-- The bell --------------------------------------------------------------

-- What nights have to say. Kept apart, so private.bell() only has to add it in.
create function private.bell_nights(p_user uuid)
returns table (kind text, at timestamptz, unread boolean, who text, title text, season integer, episode integer, room_id bigint, words text)
language sql stable security definer set search_path = '' as $$
  select n.kind, n.at, n.seen_at is null, null::text, t.name, r.season_number, r.episode_number, r.id, to_jsonb(x.starts_at) #>> '{}'
  from private.notices n join public.nights x on x.id = n.night_id join public.rooms r on r.id = x.room_id join public.titles t on t.id = r.title_id
  where n.user_id = p_user and n.at > now() - interval '60 days' and (n.kind = 'night_off' or x.starts_at > now() - interval '3 hours')
  union all
  select 'night', greatest(x.starts_at - interval '1 hour', g.joined_at), g.told_at is null, null, t.name, r.season_number, r.episode_number, r.id, to_jsonb(x.starts_at) #>> '{}'
  from public.night_going g join public.nights x on x.id = g.night_id join public.rooms r on r.id = x.room_id join public.titles t on t.id = r.title_id
  where g.user_id = p_user and x.called_off_at is null and x.starts_at < now() + interval '1 hour' and x.starts_at > now() - interval '3 hours' and r.status not in ('locked', 'closed');
$$;
do $$
declare d text := pg_get_functiondef('private.bell(uuid)'::regprocedure);
begin
  d := replace(d, '  select ''room'', r.opened_at,', '  select * from private.bell_nights(p_user)' || E'\n  union all\n' || '  select ''room'', r.opened_at,');
  if d !~ 'bell_nights' then raise exception 'bell not changed'; end if;
  execute d;
end $$;
create or replace function public.read_bell(p_until timestamptz) returns void
language sql security definer set search_path = '' as $$
  update private.notices set seen_at = now() where user_id = auth.uid() and seen_at is null and at <= p_until;
  update public.room_asks a set told_at = now() from public.rooms r
    where r.id = a.room_id and a.user_id = auth.uid() and a.told_at is null and r.opened_at <= p_until and private.room_state(r) = 'open';
  update public.night_going g set told_at = now() from public.nights n
    where n.id = g.night_id and g.user_id = auth.uid() and g.told_at is null and greatest(n.starts_at - interval '1 hour', g.joined_at) <= p_until;
  update public.strikes set seen_at = now() where user_id = auth.uid() and seen_at is null and created_at <= p_until;
  update public.appeals set seen_at = now() where user_id = auth.uid() and seen_at is null and decided_at <= p_until;
$$;

-- Leaving, and your copy ------------------------------------------------

create function private.erase_nights() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.night_going where user_id = new.id;
  -- A night nobody else is coming to goes too. Others keep theirs.
  delete from public.nights n where n.planned_by = new.id and not exists (select 1 from public.night_going g where g.night_id = n.id);
  update public.nights set planned_by = null where planned_by = new.id;
  return null;
end $$;
create trigger erase_nights after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_nights();
create function private.nights_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('room_nights', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('room', t.name, 'season', r.season_number, 'episode', r.episode_number, 'starts', n.starts_at,
      'you_planned_it', n.planned_by = auth.uid(), 'said_yes', g.joined_at, 'called_off', n.called_off_at)) order by n.starts_at), '[]')
    from public.nights n join public.rooms r on r.id = n.room_id join public.titles t on t.id = r.title_id left join public.night_going g on g.night_id = n.id and g.user_id = auth.uid()
    where n.planned_by = auth.uid() or g.user_id is not null));
$$;
create or replace function public.my_data() returns jsonb
language sql stable security definer set search_path = '' as $$ select private.base_data() || private.extra_data() || private.bell_data() || private.people_data() || private.dates_data() || private.together_data() || private.nights_data(); $$;

-- Access ----------------------------------------------------------------

alter table public.nights enable row level security;
alter table public.night_going enable row level security;
revoke all on public.nights, public.night_going from anon, authenticated, service_role;
grant select on public.nights, public.night_going to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.plan_night(uuid, public.media_type, integer, integer, integer, timestamptz), public.join_night(uuid, bigint, boolean), public.call_off_night(bigint),
  public.list_nights(public.media_type, integer, integer, bigint) from public, anon, authenticated, service_role;
grant execute on function public.plan_night(uuid, public.media_type, integer, integer, integer, timestamptz), public.join_night(uuid, bigint, boolean) to service_role;
grant execute on function public.call_off_night(bigint) to authenticated;
grant execute on function public.list_nights(public.media_type, integer, integer, bigint) to anon, authenticated;
