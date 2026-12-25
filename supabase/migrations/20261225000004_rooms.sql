-- Act 3: chat rooms. Opened by demand, text only, gated by a spoiler warning.
-- Messages are saved here first, then broadcast. Browsers can listen but never broadcast.

create type public.room_status as enum ('gathering', 'open', 'quiet', 'locked', 'closed');

alter table public.moderation_settings
  add column rooms_enabled boolean not null default true,       -- the big switch
  add column asks_to_open integer not null default 10 check (asks_to_open > 0),
  add column quiet_hours integer not null default 72 check (quiet_hours > 0),
  add column slow_seconds integer not null default 2;           -- for newly opened rooms

create table public.rooms (
  id bigint generated always as identity primary key,
  title_id bigint not null,
  media_type public.media_type not null,
  season_number integer,
  episode_number integer,
  language text not null default 'en' check (language ~ '^[a-z]{2}$'), -- English only for now
  status public.room_status not null default 'gathering',
  slow_seconds integer not null default 2 check (slow_seconds between 0 and 600),
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (title_id, media_type) references public.titles (id, media_type),
  constraint room_shape check (
    (media_type = 'movie' and season_number is null and episode_number is null)
    or (media_type = 'tv' and season_number is not null and episode_number is not null)
  ),
  constraint one_room_each unique nulls not distinct (title_id, season_number, episode_number, language)
);

create table public.room_asks (
  room_id bigint not null references public.rooms (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  asked_at timestamptz not null default now(),
  told_at timestamptz, -- when they saw that it opened
  primary key (room_id, user_id)
);
create index room_asks_user_idx on public.room_asks (user_id);

-- People who haven't seen it but accepted the spoiler warning.
create table public.room_warnings (
  room_id bigint not null references public.rooms (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  accepted_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index room_warnings_user_idx on public.room_warnings (user_id);

create table public.messages (
  id bigint generated always as identity primary key,
  room_id bigint not null references public.rooms (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  body text not null check (length(btrim(body)) between 1 and 500),
  status public.review_status not null default 'visible',
  hold_reason text,
  created_at timestamptz not null default now()
);
create index messages_room_idx on public.messages (room_id, id desc);
create index messages_author_idx on public.messages (user_id, room_id, id desc);
create index messages_held_idx on public.messages (id) where status = 'held';

create table public.mutes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  muted_by uuid not null references public.profiles (id) on delete restrict,
  until timestamptz not null,
  created_at timestamptz not null default now()
);
create index mutes_user_idx on public.mutes (user_id, until);
create index mutes_by_idx on public.mutes (muted_by);

create table public.user_blocks (
  user_id uuid not null references public.profiles (id) on delete restrict,
  blocked_id uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id),
  check (user_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

create trigger audit_rooms after update or delete on public.rooms
  for each row execute function private.write_audit();
create trigger audit_messages after update or delete on public.messages
  for each row execute function private.write_audit();
create trigger audit_mutes after insert or update or delete on public.mutes
  for each row execute function private.write_audit();

-- Helpers -------------------------------------------------------------

-- What a room is right now. Going quiet needs no timer: it's worked out here.
create function private.room_state(r public.rooms) returns public.room_status
language sql stable security definer set search_path = '' as $$
  select case
    when not s.rooms_enabled then 'closed'::public.room_status
    when r.status = 'open' and greatest(r.opened_at,
        (select m.created_at from public.messages m where m.room_id = r.id order by m.id desc limit 1))
      < now() - make_interval(hours => s.quiet_hours) then 'quiet'::public.room_status
    else r.status end
  from public.moderation_settings s;
$$;

create function private.has_seen_room(p_user uuid, r public.rooms) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.seen where user_id = p_user and title_id = r.title_id
    and season_number is not distinct from r.season_number and episode_number is not distinct from r.episode_number);
$$;

create function private.can_read_room(p_user uuid, p_room bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.room_state(r) in ('open', 'quiet', 'locked')
      and not private.is_blocked(p_user)
      and (private.has_seen_room(p_user, r)
        or exists (select 1 from public.room_warnings w where w.room_id = r.id and w.user_id = p_user))
    from public.rooms r where r.id = p_room), false);
$$;

create function private.tell_room(p_room bigint, p_event text, p_payload jsonb) returns void
language sql security definer set search_path = '' as $$
  select realtime.send(p_payload, p_event, 'room:' || p_room, true);
$$;

create function private.has_role(p_roles public.app_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and deleted_at is null and role = any (p_roles))
    and not private.is_blocked(auth.uid());
$$;

create function private.open_now(p_room bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.rooms set status = 'open', opened_at = now(),
    slow_seconds = case when status = 'gathering' then (select s.slow_seconds from public.moderation_settings s) else slow_seconds end
  where id = p_room;
  perform private.tell_room(p_room, 'room', '{}');
end $$;

create function private.find_or_make_room(p_type public.media_type, p_tmdb_id integer, p_season integer, p_episode integer)
returns public.rooms
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; v_title bigint;
begin
  select id into v_title from public.titles where media_type = p_type and tmdb_id = p_tmdb_id;
  if v_title is null then raise exception 'not_found'; end if;
  insert into public.rooms (title_id, media_type, season_number, episode_number)
  values (v_title, p_type, p_season, p_episode) on conflict on constraint one_room_each do nothing;
  select * into r from public.rooms where title_id = v_title and season_number is not distinct from p_season
    and episode_number is not distinct from p_episode and language = 'en' for update;
  return r;
end $$;

-- Asking and entering -------------------------------------------------

create function public.ask_for_room(p_user uuid, p_type public.media_type, p_tmdb_id integer, p_season integer, p_episode integer)
returns table (room_id bigint, opened boolean)
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; v_state public.room_status; v_asks integer;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if not exists (select 1 from public.seen s join public.titles t on t.id = s.title_id
      where s.user_id = p_user and t.media_type = p_type and t.tmdb_id = p_tmdb_id
        and s.season_number is not distinct from p_season and s.episode_number is not distinct from p_episode) then
    raise exception 'not_seen';
  end if;
  perform private.spend(p_user, 'ask', 30, interval '1 hour');
  r := private.find_or_make_room(p_type, p_tmdb_id, p_season, p_episode);
  v_state := private.room_state(r);
  if v_state in ('locked', 'closed') then raise exception 'room_closed'; end if;
  if v_state = 'open' then return query select r.id, true; return; end if;
  if v_state = 'quiet' and r.status = 'open' then
    -- First ask since it went quiet: start counting afresh.
    delete from public.room_asks a where a.room_id = r.id;
    update public.rooms set status = 'quiet' where id = r.id;
  end if;
  insert into public.room_asks (room_id, user_id) values (r.id, p_user) on conflict do nothing;
  select count(*) into v_asks from public.room_asks a where a.room_id = r.id;
  if v_asks >= (select asks_to_open from public.moderation_settings) then
    perform private.open_now(r.id);
    return query select r.id, true;
  else
    return query select r.id, false;
  end if;
end $$;

-- So a superadmin can open a room for a title nobody has marked yet.
create function public.ensure_title(p_type public.media_type, p_tmdb_id integer, p_name text, p_poster text, p_year integer) returns void
language sql security definer set search_path = '' as $$
  insert into public.titles (media_type, tmdb_id, name, poster_path, year) values (p_type, p_tmdb_id, p_name, p_poster, p_year)
  on conflict (media_type, tmdb_id) do update set name = excluded.name, poster_path = excluded.poster_path, year = excluded.year, refreshed_at = now();
$$;

create function public.open_room(p_type public.media_type, p_tmdb_id integer, p_season integer, p_episode integer) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  if not private.has_role('{superadmin}') then raise exception 'blocked'; end if;
  r := private.find_or_make_room(p_type, p_tmdb_id, p_season, p_episode);
  if r.status = 'closed' then raise exception 'room_closed'; end if; -- reopen it from the moderator page
  perform private.open_now(r.id);
  return r.id;
end $$;

create function public.accept_warning(p_room bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_blocked(auth.uid()) then raise exception 'blocked'; end if;
  if not exists (select 1 from public.rooms r where r.id = p_room and private.room_state(r) in ('open', 'quiet', 'locked')) then
    raise exception 'room_closed';
  end if;
  insert into public.room_warnings (room_id, user_id) values (p_room, auth.uid()) on conflict do nothing;
end $$;

-- Reading -------------------------------------------------------------

create function public.room_states(p_type public.media_type, p_tmdb_id integer, p_season integer)
returns table (room_id bigint, episode_number integer, state public.room_status, asks bigint, needed integer, asked boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.episode_number, x.state,
    case when x.state = 'quiet' and r.status = 'open' then 0 else count(a.user_id) end, s.asks_to_open,
    coalesce(bool_or(a.user_id = (select auth.uid())), false) and not (x.state = 'quiet' and r.status = 'open')
  from public.rooms r join public.titles t on t.id = r.title_id cross join public.moderation_settings s
  cross join lateral (select private.room_state(r) as state) x
  left join public.room_asks a on a.room_id = r.id
  where t.media_type = p_type and t.tmdb_id = p_tmdb_id and r.season_number is not distinct from p_season
  group by r.id, x.state, s.asks_to_open;
$$;

create function public.asks_needed() returns integer
language sql stable security definer set search_path = '' as $$
  select asks_to_open from public.moderation_settings where rooms_enabled;
$$;

create function public.room_info(p_room bigint)
returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, season_number integer, episode_number integer,
  state public.room_status, slow_seconds integer, can_read boolean, muted_until timestamptz, blocked text[])
language plpgsql security definer set search_path = '' as $$
begin
  if private.can_read_room(auth.uid(), p_room) then
    update public.room_asks a set told_at = now() where a.room_id = p_room and a.user_id = auth.uid() and a.told_at is null;
  end if;
  return query
  select r.id, r.media_type, t.tmdb_id, t.name, r.season_number, r.episode_number, private.room_state(r), r.slow_seconds,
    private.can_read_room(auth.uid(), r.id),
    (select max(m.until) from public.mutes m where m.user_id = auth.uid() and m.until > now()),
    (select coalesce(array_agg(p.username), '{}') from public.user_blocks b join public.profiles p on p.id = b.blocked_id where b.user_id = auth.uid())
  from public.rooms r join public.titles t on t.id = r.title_id where r.id = p_room and r.status <> 'gathering';
end $$;

create function public.list_messages(p_room bigint, p_before bigint)
returns table (id bigint, username text, staff boolean, body text, held boolean, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, p.username, p.role <> 'member', m.body, m.status = 'held', m.user_id = (select auth.uid()), m.created_at
  from public.messages m join public.profiles p on p.id = m.user_id
  where (select private.can_read_room(auth.uid(), p_room)) and m.room_id = p_room
    and (p_before is null or m.id < p_before)
    and (m.status = 'visible' or (m.status = 'held' and m.user_id = (select auth.uid())))
    and not exists (select 1 from public.user_blocks b where b.user_id = (select auth.uid()) and b.blocked_id = m.user_id)
  order by m.id desc limit 50;
$$;

create function public.open_rooms()
returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, poster_path text, season_number integer, episode_number integer, last_message timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.media_type, t.tmdb_id, t.name, t.poster_path, r.season_number, r.episode_number, l.at
  from public.rooms r join public.titles t on t.id = r.title_id
  left join lateral (select m.created_at as at from public.messages m where m.room_id = r.id and m.status = 'visible' order by m.id desc limit 1) l on true
  where r.status = 'open' and private.room_state(r) = 'open'
  order by coalesce(l.at, r.opened_at) desc limit 60;
$$;

create function public.my_asks()
returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, season_number integer, episode_number integer,
  state public.room_status, asks bigint, needed integer, is_news boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.media_type, t.tmdb_id, t.name, r.season_number, r.episode_number, x.state,
    (select count(*) from public.room_asks c where c.room_id = r.id), s.asks_to_open, x.state = 'open' and a.told_at is null
  from public.room_asks a join public.rooms r on r.id = a.room_id join public.titles t on t.id = r.title_id
  cross join public.moderation_settings s cross join lateral (select private.room_state(r) as state) x
  where a.user_id = (select auth.uid()) and x.state <> 'closed'
  order by (x.state = 'open' and a.told_at is null) desc, a.asked_at desc limit 50;
$$;

create function public.my_blocks() returns table (username text)
language sql stable security definer set search_path = '' as $$
  select p.username from public.user_blocks b join public.profiles p on p.id = b.blocked_id
  where b.user_id = (select auth.uid()) order by p.username;
$$;

-- Talking -------------------------------------------------------------

create function public.post_message(p_user uuid, p_room bigint, p_body text, p_hold_reason text)
returns table (id bigint, held boolean, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; p public.profiles; m public.messages; v_last timestamptz;
begin
  select * into r from public.rooms x where x.id = p_room;
  if r.id is null or private.room_state(r) <> 'open' then raise exception 'room_closed'; end if;
  if not private.can_read_room(p_user, p_room) then raise exception 'blocked'; end if;
  if exists (select 1 from public.mutes u where u.user_id = p_user and u.until > now()) then raise exception 'muted'; end if;
  if p_hold_reason = 'Link' and private.is_new(p_user) then raise exception 'no_links_yet'; end if;
  perform private.spend(p_user, 'message', 30, interval '1 minute'); -- also makes one person's messages queue up
  select max(x.created_at) into v_last from public.messages x where x.room_id = p_room and x.user_id = p_user;
  if v_last > now() - make_interval(secs => r.slow_seconds) then raise exception 'slow_mode'; end if;

  insert into public.messages (room_id, user_id, body, status, hold_reason)
  values (p_room, p_user, btrim(p_body), case when p_hold_reason is null then 'visible' else 'held' end::public.review_status, p_hold_reason)
  returning * into m;
  if m.status = 'visible' then
    select * into p from public.profiles x where x.id = p_user;
    perform private.tell_room(p_room, 'message', jsonb_build_object('id', m.id, 'username', p.username,
      'staff', p.role <> 'member', 'body', m.body, 'created_at', m.created_at));
  end if;
  return query select m.id, m.status = 'held', m.created_at;
end $$;

alter table public.reports drop constraint reports_target_type_check;
alter table public.reports add constraint reports_target_type_check check (target_type in ('profile', 'review', 'message'));

create function public.report_message(p_user uuid, p_message bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message and status = 'visible';
  if m.id is null or p_reason not in ('spoiler', 'abuse', 'spam', 'other') then raise exception 'not_found'; end if;
  if not private.can_read_room(p_user, m.room_id) then raise exception 'blocked'; end if;
  if m.user_id = p_user then raise exception 'own_message'; end if;
  perform private.spend(p_user, 'report', 15, interval '1 hour');
  insert into public.reports (reporter_id, target_type, target_id, reason) values (p_user, 'message', p_message::text, p_reason)
  on conflict (reporter_id, target_type, target_id) do nothing;
end $$;

create function public.block_author(p_message bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if m.id is null or not private.can_read_room(auth.uid(), m.room_id) then raise exception 'not_found'; end if;
  if m.user_id = auth.uid() then raise exception 'own_message'; end if;
  insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), m.user_id) on conflict do nothing;
end $$;

create function public.unblock(p_username text) returns void
language sql security definer set search_path = '' as $$
  delete from public.user_blocks where user_id = auth.uid()
    and blocked_id = (select id from public.profiles where username = p_username);
$$;

-- Moderators ----------------------------------------------------------

create function public.mod_messages()
returns table (id bigint, room_id bigint, title text, season_number integer, episode_number integer, author text, body text,
  status public.review_status, hold_reason text, reasons text[], created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'blocked'; end if;
  return query
  select m.id, m.room_id, t.name, r.season_number, r.episode_number, p.username, m.body, m.status, m.hold_reason,
    coalesce(rep.list, '{}'), m.created_at
  from public.messages m join public.rooms r on r.id = m.room_id join public.titles t on t.id = r.title_id
  join public.profiles p on p.id = m.user_id
  left join lateral (select array_agg(o.reason order by o.id) as list from public.reports o
    where o.target_type = 'message' and o.target_id = m.id::text and o.status = 'open') rep on true
  where m.status = 'held' or (rep.list is not null and m.status = 'visible')
  order by m.id limit 100;
end $$;

create function public.mod_message(p_message bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages; p public.profiles;
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  select * into m from public.messages where id = p_message for update;
  if m.id is null or p_action not in ('approve', 'remove', 'mute_hour', 'mute_day') then raise exception 'not_found'; end if;
  select * into p from public.profiles where id = m.user_id;

  if p_action in ('mute_hour', 'mute_day') then
    if p.role <> 'member' then raise exception 'staff_target'; end if;
    insert into public.mutes (user_id, muted_by, until)
    values (p.id, auth.uid(), now() + case p_action when 'mute_hour' then interval '1 hour' else interval '1 day' end);
    return;
  end if;
  if m.user_id = auth.uid() and p_action = 'approve' and not private.has_role('{superadmin}') then raise exception 'own_message'; end if;

  if p_action = 'approve' then
    update public.messages set status = 'visible', hold_reason = null where id = p_message;
    if m.status <> 'visible' then
      perform private.tell_room(m.room_id, 'message', jsonb_build_object('id', m.id, 'username', p.username,
        'staff', p.role <> 'member', 'body', m.body, 'created_at', m.created_at));
    end if;
  else
    update public.messages set status = 'removed' where id = p_message;
    perform private.tell_room(m.room_id, 'remove', jsonb_build_object('id', m.id));
  end if;
  update public.reports set status = case p_action when 'approve' then 'dismissed' else 'actioned' end::public.report_status,
    handled_by = auth.uid(), handled_at = now()
  where target_type = 'message' and target_id = p_message::text and status = 'open';
end $$;

create function public.mod_room(p_room bigint, p_action text, p_seconds integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  select * into r from public.rooms where id = p_room for update;
  if r.id is null or r.status = 'gathering' then raise exception 'not_found'; end if;
  if p_action = 'lock' and r.status = 'open' then update public.rooms set status = 'locked' where id = p_room;
  elsif p_action = 'reopen' and r.status in ('locked', 'closed') then update public.rooms set status = 'open', opened_at = now() where id = p_room;
  elsif p_action = 'close' and r.status <> 'closed' then update public.rooms set status = 'closed' where id = p_room;
  elsif p_action = 'slow' and p_seconds between 0 and 600 then update public.rooms set slow_seconds = p_seconds where id = p_room;
  else raise exception 'not_found'; end if;
  perform private.tell_room(p_room, 'room', '{}');
end $$;

create function public.mod_rooms()
returns table (id bigint, title text, season_number integer, episode_number integer, state public.room_status, slow_seconds integer, rooms_enabled boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'blocked'; end if;
  return query select r.id, t.name, r.season_number, r.episode_number, r.status, r.slow_seconds, s.rooms_enabled
  from public.moderation_settings s left join public.rooms r on r.status <> 'gathering' left join public.titles t on t.id = r.title_id
  order by (r.status in ('closed', 'locked')) desc, r.opened_at desc limit 100;
end $$;

create function public.switch_rooms(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  update public.moderation_settings set rooms_enabled = p_on where only_row;
  perform private.tell_room(r.id, 'room', '{}') from public.rooms r where r.status in ('open', 'locked', 'quiet');
end $$;

-- Your own review now says when you wrote it.
drop function public.my_review(public.media_type, integer, integer);
create function public.my_review(p_type public.media_type, p_tmdb_id integer, p_season integer)
returns table (id bigint, body text, spoiler boolean, spoiler_locked boolean, status public.review_status, deleted boolean,
  created_at timestamptz, edited_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.body, r.spoiler, r.spoiler_locked, r.status, r.deleted_at is not null, r.created_at, r.edited_at
  from public.reviews r join public.titles t on t.id = r.title_id
  where r.user_id = (select auth.uid()) and t.media_type = p_type and t.tmdb_id = p_tmdb_id
    and r.season_number is not distinct from p_season;
$$;

-- Access --------------------------------------------------------------

alter table public.rooms enable row level security;
alter table public.room_asks enable row level security;
alter table public.room_warnings enable row level security;
alter table public.messages enable row level security;
alter table public.mutes enable row level security;
alter table public.user_blocks enable row level security;
revoke all on public.rooms, public.room_asks, public.room_warnings, public.messages, public.mutes, public.user_blocks
  from anon, authenticated, service_role;
grant select on public.rooms, public.room_asks, public.messages, public.mutes to service_role;

-- Listening only. With no insert policy, browsers can't broadcast or fake a message.
create function private.may_listen(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_topic ~ '^room:[0-9]{1,18}$' then private.can_read_room(auth.uid(), substr(p_topic, 6)::bigint) else false end;
$$;
create policy "listen to rooms you can enter" on realtime.messages for select to authenticated
  using (extension = 'broadcast' and (select private.may_listen(realtime.topic())));

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
    and p.proname in ('ask_for_room','ensure_title','open_room','accept_warning','room_states','asks_needed','room_info','list_messages',
      'open_rooms','my_asks','my_blocks','post_message','report_message','block_author','unblock','mod_messages','mod_message',
      'mod_room','mod_rooms','switch_rooms','my_review')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
grant execute on function public.ask_for_room(uuid, public.media_type, integer, integer, integer),
  public.ensure_title(public.media_type, integer, text, text, integer),
  public.post_message(uuid, bigint, text, text), public.report_message(uuid, bigint, text) to service_role;
grant execute on function public.room_states(public.media_type, integer, integer), public.open_rooms(), public.asks_needed() to anon, authenticated;
grant execute on function public.open_room(public.media_type, integer, integer, integer), public.accept_warning(bigint), public.room_info(bigint),
  public.list_messages(bigint, bigint), public.my_asks(), public.my_blocks(), public.block_author(bigint), public.unblock(text),
  public.mod_messages(), public.mod_message(bigint, text), public.mod_room(bigint, text, integer), public.mod_rooms(), public.switch_rooms(boolean),
  public.my_review(public.media_type, integer, integer) to authenticated;
