-- Watching together: a shared countdown in a room, then a shared clock. Nothing is played or streamed.

create table public.showings (
  id bigint generated always as identity primary key,
  room_id bigint not null references public.rooms (id) on delete cascade,
  started_by uuid references public.profiles (id) on delete set null,
  starts_at timestamptz not null, -- when everyone presses play; moved later by the length of every pause
  paused_at timestamptz,
  minutes integer check (minutes between 1 and 1200),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
create index showings_room_idx on public.showings (room_id) where ended_at is null;
create index showings_starter_idx on public.showings (started_by);
create table public.showing_people (
  showing_id bigint not null references public.showings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (showing_id, user_id)
);
create index showing_people_user_idx on public.showing_people (user_id);
alter table public.messages add column minute smallint; -- how far into the film it was sent

-- Seconds since play was pressed. Below zero while it's still counting down.
create function private.showing_clock(s public.showings) returns double precision
language sql stable set search_path = '' as $$ select extract(epoch from coalesce(s.paused_at, now()) - s.starts_at)::double precision; $$;

-- It ends by itself 15 minutes after the credits, after 4 hours if we don't know the length, or after 3 hours on pause.
create function private.showing_on(p_room bigint) returns setof public.showings
language sql stable security definer set search_path = '' as $$
  select s.* from public.showings s where s.room_id = p_room and s.ended_at is null
    and private.showing_clock(s) < coalesce(s.minutes * 60 + 900, 14400) and (s.paused_at is null or s.paused_at > now() - interval '3 hours')
  order by s.id desc limit 1;
$$;
create function private.showing_payload(s public.showings) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'paused_at', s.paused_at, 'minutes', s.minutes, 'now', clock_timestamp(),
    'by', (select p.username from public.profiles p where p.id = s.started_by and p.deleted_at is null), 'people', (select count(*) from public.showing_people x where x.showing_id = s.id));
$$;

create function private.may_talk(p_user uuid, p_room bigint) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select private.room_state(r) from public.rooms r where r.id = p_room) is distinct from 'open' then raise exception 'room_closed'; end if;
  if not private.can_read_room(p_user, p_room) then raise exception 'blocked'; end if;
  if exists (select 1 from public.mutes u where u.user_id = p_user and u.until > now()) then raise exception 'muted'; end if;
end $$;

create function public.start_showing(p_user uuid, p_room bigint, p_wait integer, p_minutes integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.showings;
begin
  perform 1 from public.rooms r where r.id = p_room for update; -- two people starting one at once queue up
  perform private.may_talk(p_user, p_room);
  if p_wait is null or p_wait not between 30 and 3600 then raise exception 'not_found'; end if;
  if exists (select 1 from private.showing_on(p_room)) then raise exception 'showing_on'; end if;
  perform private.spend(p_user, 'showing', 6, interval '1 hour');
  delete from public.showings x where x.created_at < now() - interval '2 days';
  insert into public.showings (room_id, started_by, starts_at, minutes) values (p_room, p_user, now() + make_interval(secs => p_wait), p_minutes) returning * into s;
  insert into public.showing_people (showing_id, user_id) values (s.id, p_user);
  perform private.tell_room(p_room, 'showing', private.showing_payload(s));
  return private.showing_payload(s);
end $$;

create function public.join_showing(p_showing bigint, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.showings;
begin
  select o.* into s from public.showings x cross join lateral private.showing_on(x.room_id) o where x.id = p_showing and o.id = x.id;
  if s.id is null then raise exception 'not_found'; end if;
  if p_on then
    perform private.may_talk(auth.uid(), s.room_id);
    perform private.spend(auth.uid(), 'join_showing', 60, interval '1 hour');
    insert into public.showing_people (showing_id, user_id) values (s.id, auth.uid()) on conflict do nothing;
  else delete from public.showing_people where showing_id = s.id and user_id = auth.uid(); end if;
  if found then perform private.tell_room(s.room_id, 'showing', private.showing_payload(s)); end if;
  return private.showing_payload(s);
end $$;

-- Whoever started it runs the clock for everyone. Moderators can too.
create function public.steer_showing(p_showing bigint, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.showings; v_room bigint;
begin
  select x.room_id into v_room from public.showings x where x.id = p_showing for update;
  select o.* into s from private.showing_on(v_room) o where o.id = p_showing;
  if s.id is null then raise exception 'not_found'; end if;
  if (s.started_by is distinct from auth.uid() or private.is_blocked(auth.uid())) and not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  if p_action = 'pause' and s.paused_at is null and private.showing_clock(s) > 0 then update public.showings set paused_at = now() where id = s.id returning * into s;
  elsif p_action = 'resume' and s.paused_at is not null then update public.showings set starts_at = starts_at + (now() - paused_at), paused_at = null where id = s.id returning * into s;
  elsif p_action = 'end' then
    update public.showings set ended_at = now() where id = s.id;
    perform private.tell_room(s.room_id, 'showing', jsonb_build_object('id', s.id, 'ended', true));
    return null;
  else raise exception 'not_found'; end if;
  perform private.tell_room(s.room_id, 'showing', private.showing_payload(s));
  return private.showing_payload(s);
end $$;

-- Which rooms are watching something together, for the cards.
create function public.showings_on() returns table (room_id bigint, people bigint, clock double precision)
language sql stable security definer set search_path = '' as $$
  select o.room_id, (select count(*) from public.showing_people x where x.showing_id = o.id), private.showing_clock(o)
  from (select distinct x.room_id from public.showings x where x.ended_at is null) w cross join lateral private.showing_on(w.room_id) o
  join public.rooms r on r.id = o.room_id where private.room_state(r) = 'open' limit 60;
$$;

-- The minute goes on messages from people who are watching.
create function private.minute_now(p_user uuid, p_room bigint) returns smallint
language sql stable security definer set search_path = '' as $$
  select floor(private.showing_clock(s) / 60)::smallint from private.showing_on(p_room) s
  where private.showing_clock(s) >= 0 and private.showing_clock(s) < coalesce(s.minutes, 240) * 60 and exists (select 1 from public.showing_people x where x.showing_id = s.id and x.user_id = p_user);
$$;

create function private.erase_showings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.showing_people where user_id = new.id;
  update public.showings set started_by = null where started_by = new.id;
  return null;
end $$;
create trigger erase_showings after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_showings();
create function private.showings_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('watching_together', (select coalesce(jsonb_agg(jsonb_build_object('room', t.name, 'joined', x.joined_at, 'you_started_it', s.started_by = auth.uid()) order by x.joined_at), '[]')
    from public.showing_people x join public.showings s on s.id = x.showing_id join public.rooms r on r.id = s.room_id join public.titles t on t.id = r.title_id where x.user_id = auth.uid()));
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

select pg_temp.edit('public.my_data()', false, 'private.reads_data()', 'private.reads_data() || private.showings_data()');
select pg_temp.edit('private.message_payload(public.messages)', false, '''poll'', m.poll', '''minute'', m.minute, ''poll'', m.poll');
select pg_temp.edit('public.list_messages(bigint, bigint)', true, 'edited boolean)', 'edited boolean, minute smallint)', 'm.edited_at is not null' || E'\n  from public.messages', 'm.edited_at is not null, m.minute' || E'\n  from public.messages');
select pg_temp.edit('public.post_message(uuid, bigint, text, text, bigint, text[])', true,
  'created_at timestamp with time zone)', 'created_at timestamp with time zone, minute smallint)',
  'hold_reason, reply_to, poll)', 'hold_reason, reply_to, poll, minute)', 'p_hold_reason, p_reply_to, p_poll)', 'p_hold_reason, p_reply_to, p_poll, private.minute_now(p_user, p_room))',
  'm.status = ''held'', m.created_at;', 'm.status = ''held'', m.created_at, m.minute;');
select pg_temp.edit('public.room_info(bigint)', true, 'unread integer)', 'unread integer, showing jsonb)',
  E'else 0 end\n  from public.rooms r', E'else 0 end,\n    (select private.showing_payload(s) || jsonb_build_object(''joined'', exists (select 1 from public.showing_people x where x.showing_id = s.id and x.user_id = auth.uid())) from private.showing_on(r.id) s where private.can_read_room(auth.uid(), r.id))\n  from public.rooms r');

alter table public.showings enable row level security;
alter table public.showing_people enable row level security;
revoke all on public.showings, public.showing_people from anon, authenticated, service_role;
grant select on public.showings, public.showing_people to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.start_showing(uuid, bigint, integer, integer), public.join_showing(bigint, boolean), public.steer_showing(bigint, text), public.showings_on(), public.room_info(bigint),
  public.list_messages(bigint, bigint), public.post_message(uuid, bigint, text, text, bigint, text[]) from public, anon, authenticated, service_role;
grant execute on function public.start_showing(uuid, bigint, integer, integer), public.post_message(uuid, bigint, text, text, bigint, text[]) to service_role;
grant execute on function public.join_showing(bigint, boolean), public.steer_showing(bigint, text), public.room_info(bigint), public.list_messages(bigint, bigint) to authenticated;
grant execute on function public.showings_on() to anon, authenticated;
