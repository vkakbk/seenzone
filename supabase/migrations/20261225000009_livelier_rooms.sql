-- Reactions, replies, and how many people are in a room.

create table public.message_reactions (
  message_id bigint not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete restrict,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🔥')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index message_reactions_user_idx on public.message_reactions (user_id);

-- No foreign key on purpose: if the first message is erased, the reply stays and says so.
alter table public.messages add column reply_to bigint;

-- Who has a room open right now. Each open tab says so every 30 seconds; rows are thrown away after ten minutes.
create table private.room_presence (
  room_id bigint not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index room_presence_at_idx on private.room_presence (at);
create index room_presence_user_idx on private.room_presence (user_id);

-- Helpers -------------------------------------------------------------

create function private.reaction_counts(p_message bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.emoji, x.n), '{}') from (select emoji, count(*) as n from public.message_reactions where message_id = p_message group by emoji) x;
$$;

-- What everyone in the room is sent when a message appears.
create function private.message_payload(m public.messages) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'username', p.username, 'staff', p.role <> 'member', 'body', m.body, 'created_at', m.created_at,
    'reply_to', m.reply_to, 'reply_name', q.username, 'reply_body', q.body)
  from public.profiles p left join lateral (
    select a.username, left(o.body, 140) as body from public.messages o join public.profiles a on a.id = o.user_id where o.id = m.reply_to and o.status = 'visible') q on true
  where p.id = m.user_id;
$$;

-- Talking -------------------------------------------------------------

drop function public.post_message(uuid, bigint, text, text);
create function public.post_message(p_user uuid, p_room bigint, p_body text, p_hold_reason text, p_reply_to bigint default null)
returns table (id bigint, held boolean, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; m public.messages; v_last timestamptz;
begin
  select * into r from public.rooms x where x.id = p_room;
  if r.id is null or private.room_state(r) <> 'open' then raise exception 'room_closed'; end if;
  if not private.can_read_room(p_user, p_room) then raise exception 'blocked'; end if;
  if exists (select 1 from public.mutes u where u.user_id = p_user and u.until > now()) then raise exception 'muted'; end if;
  if p_hold_reason = 'Link' and private.is_new(p_user) then raise exception 'no_links_yet'; end if;
  if p_reply_to is not null and not exists (select 1 from public.messages o where o.id = p_reply_to and o.room_id = p_room and o.status = 'visible') then
    raise exception 'reply_gone';
  end if;
  perform private.spend(p_user, 'message', 30, interval '1 minute'); -- also makes one person's messages queue up
  select max(x.created_at) into v_last from public.messages x where x.room_id = p_room and x.user_id = p_user;
  if v_last > now() - make_interval(secs => r.slow_seconds) then raise exception 'slow_mode'; end if;

  insert into public.messages (room_id, user_id, body, status, hold_reason, reply_to)
  values (p_room, p_user, btrim(p_body), case when p_hold_reason is null then 'visible' else 'held' end::public.review_status, p_hold_reason, p_reply_to)
  returning * into m;
  if m.status = 'visible' then perform private.tell_room(p_room, 'message', private.message_payload(m)); end if;
  return query select m.id, m.status = 'held', m.created_at;
end $$;

create function public.react(p_user uuid, p_message bigint, p_emoji text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.messages; v_counts jsonb;
begin
  select * into m from public.messages where id = p_message and status = 'visible';
  if m.id is null then raise exception 'not_found'; end if;
  if (select private.room_state(r) from public.rooms r where r.id = m.room_id) <> 'open' then raise exception 'room_closed'; end if;
  if not private.can_read_room(p_user, m.room_id) then raise exception 'blocked'; end if;
  if exists (select 1 from public.mutes u where u.user_id = p_user and u.until > now()) then raise exception 'muted'; end if;
  perform private.spend(p_user, 'react', 60, interval '1 minute');
  if p_on then insert into public.message_reactions (message_id, user_id, emoji) values (p_message, p_user, p_emoji) on conflict do nothing;
  else delete from public.message_reactions where message_id = p_message and user_id = p_user and emoji = p_emoji; end if;
  v_counts := private.reaction_counts(p_message);
  perform private.tell_room(m.room_id, 'reaction', jsonb_build_object('id', p_message, 'reactions', v_counts));
  return v_counts;
exception when check_violation then raise exception 'not_found';
end $$;

-- Reading -------------------------------------------------------------

drop function public.list_messages(bigint, bigint);
create function public.list_messages(p_room bigint, p_before bigint)
returns table (id bigint, username text, staff boolean, body text, held boolean, mine boolean, created_at timestamptz,
  reply_to bigint, reply_name text, reply_body text, reactions jsonb, my_reactions text[])
language sql stable security definer set search_path = '' as $$
  select m.id, p.username, p.role <> 'member', m.body, m.status = 'held', m.user_id = (select auth.uid()), m.created_at,
    m.reply_to, q.username, q.body, private.reaction_counts(m.id),
    (select coalesce(array_agg(x.emoji), '{}') from public.message_reactions x where x.message_id = m.id and x.user_id = (select auth.uid()))
  from public.messages m join public.profiles p on p.id = m.user_id
  left join lateral (
    select a.username, left(o.body, 140) as body from public.messages o join public.profiles a on a.id = o.user_id
    where o.id = m.reply_to and o.status = 'visible'
      and not exists (select 1 from public.user_blocks b where b.user_id = (select auth.uid()) and b.blocked_id = o.user_id)) q on true
  where (select private.can_read_room(auth.uid(), p_room)) and m.room_id = p_room
    and (p_before is null or m.id < p_before)
    and (m.status = 'visible' or (m.status = 'held' and m.user_id = (select auth.uid())))
    and not exists (select 1 from public.user_blocks b where b.user_id = (select auth.uid()) and b.blocked_id = m.user_id)
  order by m.id desc limit 50;
$$;

drop function public.room_info(bigint);
create function public.room_info(p_room bigint)
returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, season_number integer, episode_number integer,
  state public.room_status, slow_seconds integer, can_read boolean, muted_until timestamptz, blocked text[], people_here bigint)
language plpgsql security definer set search_path = '' as $$
declare v_new boolean;
begin
  if private.can_read_room(auth.uid(), p_room) then
    update public.room_asks a set told_at = now() where a.room_id = p_room and a.user_id = auth.uid() and a.told_at is null;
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
    (select count(*) from private.room_presence x where x.room_id = r.id and x.at > now() - interval '75 seconds')
  from public.rooms r join public.titles t on t.id = r.title_id where r.id = p_room and r.status <> 'gathering';
end $$;

create or replace function public.mod_message(p_message bigint, p_action text) returns void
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
    if m.status <> 'visible' then perform private.tell_room(m.room_id, 'message', private.message_payload(m)); end if;
  else
    update public.messages set status = 'removed' where id = p_message;
    perform private.tell_room(m.room_id, 'remove', jsonb_build_object('id', m.id));
  end if;
  update public.reports set status = case p_action when 'approve' then 'dismissed' else 'actioned' end::public.report_status,
    handled_by = auth.uid(), handled_at = now()
  where target_type = 'message' and target_id = p_message::text and status = 'open';
end $$;

-- Your account --------------------------------------------------------

create or replace function private.erase_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.favourites where user_id = new.id;
  delete from public.want_list where user_id = new.id;
  delete from public.message_reactions where user_id = new.id;
  delete from private.room_presence where user_id = new.id;
  -- Copies of what was sent live, which quote this person in other people's replies.
  delete from realtime.messages where topic like 'room:%' and payload ->> 'reply_name' = old.username;
  new.colour := 0; new.picture_title := null; new.show_seen := false;
  return new;
end $$;

create or replace function private.extra_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('colour', p.colour, 'shows_what_you_have_seen', p.show_seen, 'picture_from', t.name) from public.profiles p left join public.titles t on t.id = p.picture_title where p.id = auth.uid()),
    'favourites', (select coalesce(jsonb_agg(t.name order by f.added_at), '[]') from public.favourites f join public.titles t on t.id = f.title_id where f.user_id = auth.uid()),
    'want_to_watch', (select coalesce(jsonb_agg(jsonb_build_object('title', t.name, 'added', w.added_at) order by w.added_at), '[]') from public.want_list w join public.titles t on t.id = w.title_id where w.user_id = auth.uid()),
    'reactions', (select coalesce(jsonb_agg(jsonb_build_object('room', t.name, 'reaction', x.emoji, 'at', x.created_at) order by x.created_at), '[]')
      from public.message_reactions x join public.messages m on m.id = x.message_id join public.rooms r on r.id = m.room_id join public.titles t on t.id = r.title_id where x.user_id = auth.uid()));
$$;

-- Access --------------------------------------------------------------

alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon, authenticated, service_role;
grant select on public.message_reactions to service_role;
revoke all on private.room_presence from anon, authenticated, service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.post_message(uuid, bigint, text, text, bigint), public.react(uuid, bigint, text, boolean),
  public.list_messages(bigint, bigint), public.room_info(bigint) from public, anon, authenticated, service_role;
grant execute on function public.post_message(uuid, bigint, text, text, bigint), public.react(uuid, bigint, text, boolean) to service_role;
grant execute on function public.list_messages(bigint, bigint), public.room_info(bigint) to authenticated;
