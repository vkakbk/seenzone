-- Picking something to watch with a friend, and polls in rooms.

-- Together ------------------------------------------------------------

-- Two people who follow each other, once both say yes, can see what's on both want lists. Never the rest of either list.
create table public.matches (
  asker_id uuid not null references public.profiles (id) on delete cascade,
  other_id uuid not null references public.profiles (id) on delete cascade,
  asked_at timestamptz not null default now(),
  agreed_at timestamptz,
  primary key (asker_id, other_id),
  check (asker_id <> other_id)
);
create unique index matches_once_idx on public.matches (least(asker_id, other_id), greatest(asker_id, other_id));
create index matches_other_idx on public.matches (other_id);

alter table private.notices drop constraint notices_kind_check;
alter table private.notices add constraint notices_kind_check check (kind in ('reply', 'review_removed', 'review_ok', 'follow', 'list_removed', 'list_ok', 'match_ask', 'match_yes'));

-- Asking someone who has already asked you is the same as saying yes.
create function public.ask_match(p_user uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_them uuid;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select id into v_them from public.profiles where username = p_username and deleted_at is null;
  if v_them is null or v_them = p_user then raise exception 'not_found'; end if;
  perform private.spend(p_user, 'match', 20, interval '1 hour');
  -- Held until we're done, so an unfollow at the same moment can't leave a match behind.
  if (select count(*) from (select 1 from public.follows where (follower_id = p_user and followed_id = v_them) or (follower_id = v_them and followed_id = p_user) order by follower_id for share) x) < 2 then
    raise exception 'not_mutual';
  end if;
  insert into public.matches (asker_id, other_id) values (p_user, v_them) on conflict do nothing;
  if found then
    -- Asking again after a no doesn't ring a second time.
    insert into private.notices (user_id, kind, actor_id) values (v_them, 'match_ask', p_user) on conflict do nothing;
    return;
  end if;
  -- One of the two asked already, maybe a moment ago.
  update public.matches set agreed_at = now() where asker_id = v_them and other_id = p_user and agreed_at is null;
  if found then insert into private.notices (user_id, kind, actor_id) values (v_them, 'match_yes', p_user) on conflict do nothing; end if;
end $$;

-- Saying no, taking a request back, and stopping are all the same. The other person isn't told.
create function public.end_match(p_username text) returns void
language sql security definer set search_path = '' as $$
  delete from public.matches x using public.profiles p where p.username = p_username
    and ((x.asker_id = auth.uid() and x.other_id = p.id) or (x.asker_id = p.id and x.other_id = auth.uid()));
$$;

-- Unfollowing, blocking and leaving all remove a follow, so this covers them too.
create function private.follow_ends_match() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.matches where (asker_id = old.follower_id and other_id = old.followed_id) or (asker_id = old.followed_id and other_id = old.follower_id);
  return null;
end $$;
create trigger follow_ends_match after delete on public.follows for each row execute function private.follow_ends_match();

create function private.both_want(a uuid, b uuid) returns table (title_id bigint, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.title_id, greatest(x.added_at, y.added_at) from public.want_list x join public.want_list y on y.title_id = x.title_id and y.user_id = b where x.user_id = a;
$$;

create function public.both_want(p_username text) returns table (media_type public.media_type, tmdb_id integer, name text, poster_path text, year integer)
language sql stable security definer set search_path = '' as $$
  select t.media_type, t.tmdb_id, t.name, t.poster_path, t.year
  from public.profiles p cross join lateral private.both_want((select auth.uid()), p.id) w join public.titles t on t.id = w.title_id
  where p.username = p_username and exists (select 1 from public.matches x where x.agreed_at is not null
    and ((x.asker_id = (select auth.uid()) and x.other_id = p.id) or (x.asker_id = p.id and x.other_id = (select auth.uid()))))
  order by w.at desc, t.id limit 500;
$$;

create function public.my_matches() returns table (username text, colour smallint, picture text, state text, titles bigint)
language sql stable security definer set search_path = '' as $$
  select p.username, p.colour, (select poster_path from public.titles where id = p.picture_title),
    case when x.agreed_at is not null then 'on' when x.other_id = (select auth.uid()) then 'asks_me' else 'asked' end,
    case when x.agreed_at is not null then (select count(*) from private.both_want((select auth.uid()), p.id)) end
  from public.matches x join public.profiles p on p.id = case when x.asker_id = (select auth.uid()) then x.other_id else x.asker_id end
  where (select auth.uid()) in (x.asker_id, x.other_id) and p.deleted_at is null
  order by (x.agreed_at is null and x.other_id = (select auth.uid())) desc, coalesce(x.agreed_at, x.asked_at) desc limit 200;
$$;

drop function public.how_we_stand(text);
create function public.how_we_stand(p_username text) returns table (following boolean, follows_me boolean, blocked boolean, together text)
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = p.id),
    exists (select 1 from public.follows where follower_id = p.id and followed_id = auth.uid()),
    exists (select 1 from public.user_blocks where user_id = auth.uid() and blocked_id = p.id),
    (select case when x.agreed_at is not null then 'on' when x.asker_id = p.id then 'asks_me' else 'asked' end from public.matches x
      where (x.asker_id = auth.uid() and x.other_id = p.id) or (x.asker_id = p.id and x.other_id = auth.uid()))
  from public.profiles p where p.username = p_username and p.deleted_at is null;
$$;

create or replace function private.bell(p_user uuid)
returns TABLE(kind text, at timestamp with time zone, unread boolean, who text, title text, season integer, episode integer, room_id bigint, words text)
language sql
stable security definer
set search_path TO ''
AS $$
  select 'reply', n.at, n.seen_at is null, p.username, t.name, r.season_number, r.episode_number, r.id, left(m.body, 140)
  from private.notices n join public.messages m on m.id = n.message_id join public.profiles p on p.id = m.user_id
    join public.rooms r on r.id = m.room_id join public.titles t on t.id = r.title_id
  where n.user_id = p_user and n.kind = 'reply' and m.status = 'visible' and n.at > now() - interval '60 days' and r.id in (
      select x.room_id from (select distinct m2.room_id from private.notices n2 join public.messages m2 on m2.id = n2.message_id
        where n2.user_id = p_user and n2.kind = 'reply' and n2.at > now() - interval '60 days' offset 0) x where private.can_read_room(p_user, x.room_id))
    and not exists (select 1 from public.user_blocks b where b.user_id = p_user and b.blocked_id = m.user_id)
  union all
  select n.kind, n.at, n.seen_at is null, null, t.name, v.season_number, null, null, null
  from private.notices n join public.reviews v on v.id = n.review_id join public.titles t on t.id = v.title_id
  where n.user_id = p_user and v.deleted_at is null and n.at > now() - interval '60 days'
  union all
  select n.kind, n.at, n.seen_at is null, null, l.name, null, null, null, null
  from private.notices n join public.lists l on l.id = n.list_id where n.user_id = p_user and n.at > now() - interval '60 days'
  union all
  select 'follow', n.at, n.seen_at is null, p.username, null, null, null, null, null
  from private.notices n join public.profiles p on p.id = n.actor_id join public.follows f on f.follower_id = n.actor_id and f.followed_id = p_user
  where n.user_id = p_user and n.kind = 'follow' and n.at > now() - interval '60 days'
  union all
  select n.kind, n.at, n.seen_at is null, p.username, null, null, null, null, null
  from private.notices n join public.profiles p on p.id = n.actor_id
  where n.user_id = p_user and n.kind in ('match_ask', 'match_yes') and n.at > now() - interval '60 days' and exists (select 1 from public.matches x
    where case n.kind when 'match_ask' then x.asker_id = n.actor_id and x.other_id = p_user and x.agreed_at is null
      else x.asker_id = p_user and x.other_id = n.actor_id and x.agreed_at is not null end)
  union all
  select 'room', r.opened_at, a.told_at is null, null, t.name, r.season_number, r.episode_number, r.id, null
  from public.room_asks a join public.rooms r on r.id = a.room_id join public.titles t on t.id = r.title_id
  where a.user_id = p_user and r.opened_at > now() - interval '60 days' and private.room_state(r) = 'open'
  union all
  select 'strike', k.created_at, k.seen_at is null, null, null, null, null, null, k.rule
  from public.strikes k where k.user_id = p_user and (k.seen_at is null or k.created_at > now() - interval '60 days')
  union all
  select case a.status when 'overturned' then 'appeal_yes' else 'appeal_no' end, a.decided_at, a.seen_at is null, null, null, null, null, null, a.target_type
  from public.appeals a where a.user_id = p_user and a.decided_at is not null and (a.seen_at is null or a.decided_at > now() - interval '60 days');
$$;

-- Polls ---------------------------------------------------------------

-- A poll is a message with choices, so holding, reporting, removing, blocking and replying already work.
alter table public.messages add column poll text[] check (poll is null or cardinality(poll) between 2 and 4);

create table public.message_votes (
  message_id bigint not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete restrict,
  choice smallint not null check (choice between 1 and 4),
  at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index message_votes_user_idx on public.message_votes (user_id);

create function private.poll_votes(m public.messages) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select case when m.poll is not null then (select array_agg(coalesce(c.n, 0) order by g)
    from generate_series(1, cardinality(m.poll)) g left join (select v.choice, count(*) as n from public.message_votes v where v.message_id = m.id group by 1) c on c.choice = g) end;
$$;
create function private.whole_message(m public.messages) returns text
language sql immutable set search_path = '' as $$ select m.body || coalesce(E'\n- ' || array_to_string(m.poll, E'\n- '), ''); $$;

create or replace function private.message_payload(m public.messages) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'username', p.username, 'staff', p.role <> 'member', 'body', m.body, 'created_at', m.created_at,
    'reply_to', m.reply_to, 'reply_name', q.username, 'reply_body', q.body, 'poll', m.poll, 'votes', private.poll_votes(m))
  from public.profiles p left join lateral (
    select a.username, left(o.body, 140) as body from public.messages o join public.profiles a on a.id = o.user_id where o.id = m.reply_to and o.status = 'visible') q on true
  where p.id = m.user_id;
$$;

drop function public.post_message(uuid, bigint, text, text, bigint);
create function public.post_message(p_user uuid, p_room bigint, p_body text, p_hold_reason text, p_reply_to bigint default null, p_poll text[] default null)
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
  if p_poll is not null then
    if not private.has_seen_room(p_user, r) then raise exception 'not_seen_poll'; end if;
    select array_agg(btrim(w) order by n) into p_poll from unnest(p_poll) with ordinality as x (w, n);
    if p_poll is null or cardinality(p_poll) not between 2 and 4 or length(btrim(p_body)) > 200 or exists (select 1 from unnest(p_poll) w where w is null or length(w) not between 1 and 80)
      or (select count(distinct lower(w)) from unnest(p_poll) w) < cardinality(p_poll) then raise exception 'bad_poll'; end if;
    perform private.spend(p_user, 'poll', 5, interval '1 hour');
  end if;
  perform private.spend(p_user, 'message', 30, interval '1 minute'); -- also makes one person's messages queue up
  select max(x.created_at) into v_last from public.messages x where x.room_id = p_room and x.user_id = p_user;
  if v_last > now() - make_interval(secs => r.slow_seconds) then raise exception 'slow_mode'; end if;

  insert into public.messages (room_id, user_id, body, status, hold_reason, reply_to, poll)
  values (p_room, p_user, btrim(p_body), case when p_hold_reason is null then 'visible' else 'held' end::public.review_status, p_hold_reason, p_reply_to, p_poll)
  returning * into m;
  if m.status = 'visible' then perform private.tell_room(p_room, 'message', private.message_payload(m)); end if;
  return query select m.id, m.status = 'held', m.created_at;
end $$;

-- One vote each, which can be changed. A poll takes votes for a day.
create function public.vote_in_poll(p_user uuid, p_message bigint, p_choice integer) returns bigint[]
language plpgsql security definer set search_path = '' as $$
declare m public.messages; r public.rooms; v_votes bigint[];
begin
  select * into m from public.messages where id = p_message and status = 'visible' and poll is not null;
  if m.id is null or p_choice is null or p_choice not between 1 and cardinality(m.poll) then raise exception 'not_found'; end if;
  select * into r from public.rooms where id = m.room_id;
  if private.room_state(r) <> 'open' then raise exception 'room_closed'; end if;
  if not private.can_read_room(p_user, r.id) then raise exception 'blocked'; end if;
  if not private.has_seen_room(p_user, r) then raise exception 'not_seen_poll'; end if;
  if exists (select 1 from public.mutes u where u.user_id = p_user and u.until > now()) then raise exception 'muted'; end if;
  if m.created_at < now() - interval '1 day' then raise exception 'poll_over'; end if;
  perform private.spend(p_user, 'react', 60, interval '1 minute');
  insert into public.message_votes (message_id, user_id, choice) values (p_message, p_user, p_choice)
  on conflict (message_id, user_id) do update set choice = excluded.choice, at = now() where message_votes.choice <> excluded.choice;
  v_votes := private.poll_votes(m);
  if found then perform private.tell_room(m.room_id, 'poll', jsonb_build_object('id', p_message, 'votes', v_votes)); end if;
  return v_votes;
end $$;

drop function public.list_messages(bigint, bigint);
create function public.list_messages(p_room bigint, p_before bigint)
returns table (id bigint, username text, staff boolean, body text, held boolean, mine boolean, created_at timestamptz,
  reply_to bigint, reply_name text, reply_body text, reactions jsonb, my_reactions text[], poll text[], votes bigint[], my_vote smallint)
language sql stable security definer set search_path = '' as $$
  select m.id, p.username, p.role <> 'member', m.body, m.status = 'held', m.user_id = (select auth.uid()), m.created_at,
    m.reply_to, q.username, q.body, private.reaction_counts(m.id),
    (select coalesce(array_agg(x.emoji), '{}') from public.message_reactions x where x.message_id = m.id and x.user_id = (select auth.uid())),
    m.poll, private.poll_votes(m), (select v.choice from public.message_votes v where v.message_id = m.id and v.user_id = (select auth.uid()))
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
  state public.room_status, slow_seconds integer, can_read boolean, muted_until timestamptz, blocked text[], people_here bigint, seen boolean)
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
    (select count(*) from private.room_presence x where x.room_id = r.id and x.at > now() - interval '75 seconds'),
    private.has_seen_room(auth.uid(), r)
  from public.rooms r join public.titles t on t.id = r.title_id where r.id = p_room and r.status <> 'gathering';
end $$;

create or replace function public.mod_messages()
returns TABLE(id bigint, room_id bigint, title text, season_number integer, episode_number integer, author text, body text, status review_status, hold_reason text, reasons text[], created_at timestamp with time zone)
language plpgsql
stable security definer
set search_path TO ''
AS $$
begin
  if not private.is_staff() then raise exception 'blocked'; end if;
  return query
  select m.id, m.room_id, t.name, r.season_number, r.episode_number, p.username, private.whole_message(m), m.status, m.hold_reason,
    coalesce(rep.list, '{}'), m.created_at
  from public.messages m join public.rooms r on r.id = m.room_id join public.titles t on t.id = r.title_id
  join public.profiles p on p.id = m.user_id
  left join lateral (select array_agg(o.reason order by o.id) as list from public.reports o
    where o.target_type = 'message' and o.target_id = m.id::text and o.status = 'open') rep on true
  where m.id in (select h.id from public.messages h where h.status = 'held' union all select o.target_id::bigint from public.reports o where o.target_type = 'message' and o.status = 'open')
    and (m.status = 'held' or (rep.list is not null and m.status = 'visible'))
  order by m.id limit 100;
end $$;

create or replace function public.give_strike(p_username text, p_rule text, p_note text, p_from text default null)
returns table (number integer, banned_until timestamptz)
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_number integer; v_ban bigint; v_until timestamptz; v_evidence text;
begin
  p := private.target_person(p_username, '{moderator,admin,superadmin}');
  if p_from ~ '^message:[0-9]{1,18}$' then
    select private.whole_message(m) into v_evidence from public.messages m where m.id = split_part(p_from, ':', 2)::bigint and m.user_id = p.id;
  elsif p_from ~ '^review:[0-9]{1,18}$' then
    select r.body into v_evidence from public.reviews r where r.id = split_part(p_from, ':', 2)::bigint and r.user_id = p.id;
  elsif p_from ~ '^list:[0-9]{1,18}$' then
    select concat_ws(E'\n', l.name, nullif(l.about, '')) into v_evidence from public.lists l where l.id = split_part(p_from, ':', 2)::bigint and l.user_id = p.id and l.is_public;
  end if;
  v_number := private.live_strikes(p.id) + 1;
  if v_number > 1 then
    v_until := case v_number when 2 then now() + interval '1 day' when 3 then now() + interval '7 days' end;
    insert into public.bans (user_id, issued_by, reason, ends_at) values (p.id, auth.uid(), btrim(p_note), v_until) returning id into v_ban;
  end if;
  insert into public.strikes (user_id, issued_by, rule, note, evidence, number, ban_id)
  values (p.id, auth.uid(), p_rule, btrim(p_note), v_evidence, v_number, v_ban);
  return query select v_number, v_until;
end $$;

-- Leaving, and your copy ----------------------------------------------

create function private.erase_votes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin delete from public.message_votes where user_id = new.id; return null; end $$;
create trigger erase_votes after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_votes();

create function private.together_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'picking_together', (select coalesce(jsonb_agg(jsonb_build_object('with', p.username, 'asked_by', case when x.asker_id = auth.uid() then 'you' else 'them' end, 'asked', x.asked_at, 'agreed', x.agreed_at) order by x.asked_at), '[]')
      from public.matches x join public.profiles p on p.id = case when x.asker_id = auth.uid() then x.other_id else x.asker_id end where auth.uid() in (x.asker_id, x.other_id)),
    'polls', (select coalesce(jsonb_agg(jsonb_build_object('question', m.body, 'choices', m.poll, 'at', m.created_at) order by m.id), '[]') from public.messages m where m.user_id = auth.uid() and m.poll is not null),
    'poll_votes', (select coalesce(jsonb_agg(jsonb_build_object('room', t.name, 'picked', m.poll[v.choice], 'at', v.at) order by v.at), '[]')
      from public.message_votes v join public.messages m on m.id = v.message_id join public.rooms r on r.id = m.room_id join public.titles t on t.id = r.title_id where v.user_id = auth.uid()));
$$;
create or replace function public.my_data() returns jsonb
language sql stable security definer set search_path = '' as $$ select private.base_data() || private.extra_data() || private.bell_data() || private.people_data() || private.dates_data() || private.together_data(); $$;

-- Access --------------------------------------------------------------

alter table public.matches enable row level security;
alter table public.message_votes enable row level security;
revoke all on public.matches, public.message_votes from anon, authenticated, service_role;
grant select on public.matches, public.message_votes to service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.ask_match(uuid, text), public.end_match(text), public.both_want(text), public.my_matches(), public.how_we_stand(text), public.vote_in_poll(uuid, bigint, integer),
  public.post_message(uuid, bigint, text, text, bigint, text[]), public.list_messages(bigint, bigint), public.room_info(bigint) from public, anon, authenticated, service_role;
grant execute on function public.ask_match(uuid, text), public.vote_in_poll(uuid, bigint, integer), public.post_message(uuid, bigint, text, text, bigint, text[]) to service_role;
grant execute on function public.end_match(text), public.both_want(text), public.my_matches(), public.how_we_stand(text), public.list_messages(bigint, bigint), public.room_info(bigint) to authenticated;
