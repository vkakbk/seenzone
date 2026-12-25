-- The bell (replies, rooms opening, moderator decisions) and "Up next" for shows.

-- Only what isn't already recorded elsewhere. Rooms, strikes and appeals have their own "seen" times.
create table private.notices (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('reply', 'review_removed', 'review_ok')),
  message_id bigint references public.messages (id) on delete cascade,
  review_id bigint references public.reviews (id) on delete cascade,
  at timestamptz not null default now(),
  seen_at timestamptz,
  constraint one_notice_each unique nulls not distinct (user_id, kind, message_id, review_id)
);
create index notices_message_idx on private.notices (message_id);
create index notices_review_idx on private.notices (review_id);

-- Shows someone has stopped watching, so they leave "Up next".
create table public.stopped_shows (
  user_id uuid not null references public.profiles (id) on delete restrict,
  title_id bigint not null references public.titles (id) on delete restrict,
  stopped_at timestamptz not null default now(),
  primary key (user_id, title_id)
);
create index stopped_shows_title_idx on public.stopped_shows (title_id);

-- Making notices ------------------------------------------------------

-- Runs when a message appears: straight away, or once a moderator lets it through.
create function private.notice_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.notices (user_id, kind, message_id)
  select o.user_id, 'reply', new.id from public.messages o where o.id = new.reply_to and o.user_id <> new.user_id
  on conflict do nothing;
  return null;
end $$;
create trigger notice_reply after insert or update of status on public.messages
  for each row when (new.status = 'visible' and new.reply_to is not null) execute function private.notice_reply();

-- Only for a moderator's decision. The server saves the author's own edits with nobody signed in.
create function private.notice_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or auth.uid() = new.user_id then return null; end if;
  delete from private.notices where review_id = new.id;
  if new.status = 'removed' or old.status = 'held' then
    insert into private.notices (user_id, kind, review_id) values (new.user_id, case new.status when 'removed' then 'review_removed' else 'review_ok' end, new.id);
  end if;
  return null;
end $$;
create trigger notice_review after update of status on public.reviews
  for each row when (old.status is distinct from new.status) execute function private.notice_review();

-- Being in the room counts as reading its replies.
create function private.notice_read_in_room() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.notices n set seen_at = now() from public.messages m
  where n.user_id = new.user_id and n.seen_at is null and m.id = n.message_id and m.room_id = new.room_id;
  return null;
end $$;
create trigger notice_read_in_room after insert or update on private.room_presence for each row execute function private.notice_read_in_room();

create function private.back_to_watching() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.stopped_shows where user_id = new.user_id and title_id = new.title_id;
  return null;
end $$;
create trigger back_to_watching after insert on public.seen for each row when (new.media_type = 'tv') execute function private.back_to_watching();

create function private.erase_bell() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.notices where user_id = new.id;
  delete from public.stopped_shows where user_id = new.id;
  return null;
end $$;
create trigger erase_bell after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_bell();

-- Reading the bell ----------------------------------------------------

create function private.bell(p_user uuid)
returns table (kind text, at timestamptz, unread boolean, who text, title text, season integer, episode integer, room_id bigint, words text)
language sql stable security definer set search_path = '' as $$
  select 'reply', n.at, n.seen_at is null, p.username, t.name, r.season_number, r.episode_number, r.id, left(m.body, 140)
  from private.notices n join public.messages m on m.id = n.message_id join public.profiles p on p.id = m.user_id
    join public.rooms r on r.id = m.room_id join public.titles t on t.id = r.title_id
  where n.user_id = p_user and n.kind = 'reply' and m.status = 'visible' and n.at > now() - interval '60 days' and private.can_read_room(p_user, r.id)
    and not exists (select 1 from public.user_blocks b where b.user_id = p_user and b.blocked_id = m.user_id)
  union all
  select n.kind, n.at, n.seen_at is null, null, t.name, v.season_number, null, null, null
  from private.notices n join public.reviews v on v.id = n.review_id join public.titles t on t.id = v.title_id
  where n.user_id = p_user and v.deleted_at is null and n.at > now() - interval '60 days'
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

create function public.my_bell()
returns table (kind text, at timestamptz, unread boolean, who text, title text, season integer, episode integer, room_id bigint, words text)
language sql stable security definer set search_path = '' as $$
  select * from private.bell((select auth.uid())) b order by b.unread desc, b.at desc limit 60;
$$;
create function public.bell_count() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from private.bell((select auth.uid())) b where b.unread;
$$;
-- Up to the newest thing that was on the page, so anything that arrives meanwhile still counts.
create function public.read_bell(p_until timestamptz) returns void
language sql security definer set search_path = '' as $$
  update private.notices set seen_at = now() where user_id = auth.uid() and seen_at is null and at <= p_until;
  update public.room_asks a set told_at = now() from public.rooms r
    where r.id = a.room_id and a.user_id = auth.uid() and a.told_at is null and r.opened_at <= p_until and private.room_state(r) = 'open';
  update public.strikes set seen_at = now() where user_id = auth.uid() and seen_at is null and created_at <= p_until;
  update public.appeals set seen_at = now() where user_id = auth.uid() and seen_at is null and decided_at <= p_until;
$$;

-- Up next -------------------------------------------------------------

-- How far you've got in each show. Specials (season 0) don't move you on.
create function public.my_shows(p_limit integer)
returns table (tmdb_id integer, name text, poster_path text, season integer, episode integer, last_seen timestamptz, stopped boolean)
language sql stable security definer set search_path = '' as $$
  select t.tmdb_id, t.name, t.poster_path, (max(array[s.season_number, s.episode_number]))[1], (max(array[s.season_number, s.episode_number]))[2],
    max(s.seen_at), exists (select 1 from public.stopped_shows x where x.user_id = (select auth.uid()) and x.title_id = t.id)
  from public.seen s join public.titles t on t.id = s.title_id
  where s.user_id = (select auth.uid()) and s.media_type = 'tv' and s.season_number > 0
  group by t.id order by max(s.seen_at) desc, t.id desc limit least(p_limit, 60);
$$;

create function public.stop_show(p_user uuid, p_tmdb_id integer, p_stop boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  select id into v_title from public.titles where media_type = 'tv' and tmdb_id = p_tmdb_id;
  if not p_stop then delete from public.stopped_shows where user_id = p_user and title_id = v_title; return; end if;
  if not exists (select 1 from public.seen where user_id = p_user and title_id = v_title) then raise exception 'not_seen'; end if;
  insert into public.stopped_shows (user_id, title_id) values (p_user, v_title) on conflict do nothing;
end $$;

-- Your copy -----------------------------------------------------------

create function private.bell_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'notifications', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('about', b.kind, 'at', b.at, 'from', b.who, 'title', b.title, 'read', not b.unread)) order by b.at), '[]') from private.bell(auth.uid()) b),
    'shows_you_stopped', (select coalesce(jsonb_agg(jsonb_build_object('title', t.name, 'at', x.stopped_at) order by x.stopped_at), '[]') from public.stopped_shows x join public.titles t on t.id = x.title_id where x.user_id = auth.uid()));
$$;
create or replace function public.my_data() returns jsonb
language sql stable security definer set search_path = '' as $$ select private.base_data() || private.extra_data() || private.bell_data(); $$;

-- Access --------------------------------------------------------------

alter table public.stopped_shows enable row level security;
revoke all on public.stopped_shows from anon, authenticated, service_role;
grant select on public.stopped_shows to service_role;
revoke all on private.notices from anon, authenticated, service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.my_bell(), public.bell_count(), public.read_bell(timestamptz), public.my_shows(integer), public.stop_show(uuid, integer, boolean), public.my_data()
  from public, anon, authenticated, service_role;
grant execute on function public.my_bell(), public.bell_count(), public.read_bell(timestamptz), public.my_shows(integer), public.my_data() to authenticated;
grant execute on function public.stop_show(uuid, integer, boolean) to service_role;
