-- Following people, and lists people make.

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete restrict,
  followed_id uuid not null references public.profiles (id) on delete restrict,
  at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create index follows_followed_idx on public.follows (followed_id);
-- For the feed: each person's newest things.
create index reviews_by_person_idx on public.reviews (user_id, created_at desc) where status = 'visible' and deleted_at is null;

create table public.lists (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 80),
  about text not null default '' check (length(about) <= 500),
  is_public boolean not null default false,
  status public.review_status not null default 'visible', -- only matters while it's public
  hold_reason text,
  created_at timestamptz not null default now(),
  shared_at timestamptz -- when it first became public, for the feed
);
create index lists_user_idx on public.lists (user_id, id desc);
create table public.list_items (
  list_id bigint not null references public.lists (id) on delete cascade,
  title_id bigint not null references public.titles (id) on delete restrict,
  place integer not null,
  primary key (list_id, title_id)
);
create index list_items_title_idx on public.list_items (title_id);

-- Moderation keeps a record, but nobody's private lists end up in it.
create trigger audit_list_status after update on public.lists for each row when (old.status is distinct from new.status) execute function private.write_audit();
create trigger audit_list_gone after delete on public.lists for each row when (old.is_public) execute function private.write_audit();

alter table public.reports drop constraint reports_target_type_check;
alter table public.reports add constraint reports_target_type_check check (target_type in ('profile', 'review', 'message', 'list'));
alter table public.appeals drop constraint appeals_target_type_check;
alter table public.appeals add constraint appeals_target_type_check check (target_type in ('strike', 'ban', 'review', 'list'));

alter table private.notices
  add column list_id bigint references public.lists (id) on delete cascade,
  add column actor_id uuid references public.profiles (id) on delete cascade,
  drop constraint notices_kind_check, drop constraint one_notice_each;
alter table private.notices
  add constraint notices_kind_check check (kind in ('reply', 'review_removed', 'review_ok', 'follow', 'list_removed', 'list_ok')),
  add constraint one_notice_each unique nulls not distinct (user_id, kind, message_id, review_id, list_id, actor_id);
create index notices_list_idx on private.notices (list_id);
create index notices_actor_idx on private.notices (actor_id);

-- Following -----------------------------------------------------------

-- Either of them has blocked the other.
create function private.apart(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks where (user_id = a and blocked_id = b) or (user_id = b and blocked_id = a));
$$;

create function public.set_follow(p_user uuid, p_username text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_them uuid;
begin
  select id into v_them from public.profiles where username = p_username and deleted_at is null;
  if v_them is null then raise exception 'not_found'; end if;
  if not p_on then delete from public.follows where follower_id = p_user and followed_id = v_them; return; end if;
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if v_them = p_user then raise exception 'not_found'; end if;
  if private.apart(p_user, v_them) then raise exception 'cant_follow'; end if;
  perform private.spend(p_user, 'follow', 60, interval '1 hour');
  if (select count(*) from public.follows where follower_id = p_user) >= 1000 then raise exception 'follow_full'; end if;
  insert into public.follows (follower_id, followed_id) values (p_user, v_them) on conflict do nothing;
  -- Following again later doesn't ring a second time.
  if found then insert into private.notices (user_id, kind, actor_id) values (v_them, 'follow', p_user) on conflict do nothing; end if;
end $$;

create function private.block_ends_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows where (follower_id = new.user_id and followed_id = new.blocked_id) or (follower_id = new.blocked_id and followed_id = new.user_id);
  return null;
end $$;
create trigger block_ends_follow after insert on public.user_blocks for each row execute function private.block_ends_follow();

create function public.block_person(p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_them uuid;
begin
  select id into v_them from public.profiles where username = p_username and deleted_at is null;
  if v_them is null or v_them = auth.uid() then raise exception 'not_found'; end if;
  insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), v_them) on conflict do nothing;
end $$;

create function public.drop_follower(p_username text) returns void
language sql security definer set search_path = '' as $$
  delete from public.follows where followed_id = auth.uid() and follower_id = (select id from public.profiles where username = p_username);
$$;

create function public.how_we_stand(p_username text) returns table (following boolean, follows_me boolean, blocked boolean)
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = p.id),
    exists (select 1 from public.follows where follower_id = p.id and followed_id = auth.uid()),
    exists (select 1 from public.user_blocks where user_id = auth.uid() and blocked_id = p.id)
  from public.profiles p where p.username = p_username and p.deleted_at is null;
$$;

create function public.my_people(p_followers boolean) returns table (username text, colour smallint, picture text, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.username, p.colour, (select poster_path from public.titles where id = p.picture_title), f.at
  from public.follows f join public.profiles p on p.id = case when p_followers then f.follower_id else f.followed_id end
  where case when p_followers then f.followed_id else f.follower_id end = (select auth.uid()) and p.deleted_at is null
  order by f.at desc limit 1000;
$$;

-- Only things anyone could find on their profile: reviews, favourites and public lists.
create function public.my_feed(p_limit integer, p_offset integer)
returns table (kind text, at timestamptz, username text, colour smallint, picture text, media_type public.media_type, tmdb_id integer, title text, poster_path text, year integer,
  season integer, body text, spoiler boolean, rating integer, list_id bigint, items bigint)
language sql stable security definer set search_path = '' as $$
  with them as (select f.followed_id as id from public.follows f where f.follower_id = (select auth.uid())),
  x as (
    select 'review' as kind, r.created_at as at, r.user_id, r.title_id, r.season_number, r.body, r.spoiler, null::bigint as list_id
    from them cross join lateral (select * from public.reviews v where v.user_id = them.id and v.status = 'visible' and v.deleted_at is null order by v.created_at desc limit 200) r
    union all
    select 'favourite', f.added_at, f.user_id, f.title_id, null, null, false, null from public.favourites f join them on them.id = f.user_id
    union all
    select 'list', l.shared_at, l.user_id, null, null, l.name, false, l.id
    from public.lists l join them on them.id = l.user_id where l.is_public and l.status = 'visible' and exists (select 1 from public.list_items i where i.list_id = l.id)
  )
  select x.kind, x.at, p.username, p.colour, (select poster_path from public.titles where id = p.picture_title), t.media_type, t.tmdb_id, t.name, t.poster_path, t.year,
    x.season_number, x.body, x.spoiler,
    case when x.kind = 'review' then (select g.value::integer from public.ratings g where g.user_id = x.user_id and g.title_id = x.title_id and g.season_number is not distinct from x.season_number) end,
    x.list_id, (select count(*) from public.list_items i where i.list_id = x.list_id)
  from x join public.profiles p on p.id = x.user_id
  left join public.titles t on t.id = coalesce(x.title_id, (select i.title_id from public.list_items i where i.list_id = x.list_id order by i.place limit 1))
  order by x.at desc, x.kind, x.user_id, x.title_id limit least(p_limit, 50) offset p_offset;
$$;

-- Lists ---------------------------------------------------------------

create function public.save_list(p_user uuid, p_id bigint, p_name text, p_about text, p_public boolean, p_hold_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_status public.review_status := case when p_public and p_hold_reason is not null then 'held' else 'visible' end;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  perform 1 from public.profiles where id = p_user for update;
  if p_id is null then
    if (select count(*) from public.lists where user_id = p_user) >= 100 then raise exception 'lists_full'; end if;
  else
    select * into l from public.lists where id = p_id and user_id = p_user for update;
    if l.id is null then raise exception 'not_found'; end if;
    if l.status = 'removed' then raise exception 'removed'; end if;
  end if;
  perform private.spend(p_user, 'list', 30, interval '1 hour');
  if p_id is null then
    insert into public.lists (user_id, name, about, is_public, status, hold_reason, shared_at)
    values (p_user, btrim(p_name), btrim(p_about), p_public, v_status, case v_status when 'held' then p_hold_reason end, case when p_public then now() end) returning * into l;
  else
    update public.lists set name = btrim(p_name), about = btrim(p_about), is_public = p_public, status = v_status, hold_reason = case v_status when 'held' then p_hold_reason end,
      shared_at = coalesce(shared_at, case when p_public then now() end) where id = p_id;
  end if;
  return l.id;
end $$;

create function public.delete_list(p_user uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.lists where id = p_id and user_id = p_user;
  if not found then raise exception 'not_found'; end if;
  update public.reports set status = 'dismissed', handled_at = now() where target_type = 'list' and target_id = p_id::text and status = 'open';
  delete from public.appeals where target_type = 'list' and target_id = p_id;
end $$;

create function public.put_on_list(p_user uuid, p_id bigint, p_type public.media_type, p_tmdb_id integer, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  perform 1 from public.lists where id = p_id and user_id = p_user for update;
  if not found then raise exception 'not_found'; end if;
  select id into v_title from public.titles where media_type = p_type and tmdb_id = p_tmdb_id;
  if not p_on then delete from public.list_items where list_id = p_id and title_id = v_title; return; end if;
  if v_title is null then raise exception 'not_found'; end if;
  perform private.spend(p_user, 'list_item', 200, interval '10 minutes');
  if (select count(*) from public.list_items where list_id = p_id) >= 200 then raise exception 'one_list_full'; end if;
  insert into public.list_items (list_id, title_id, place) values (p_id, v_title, coalesce((select max(place) from public.list_items where list_id = p_id), 0) + 1) on conflict do nothing;
end $$;

-- Swaps with the one above or below, or goes straight to the top.
create function public.move_on_list(p_user uuid, p_id bigint, p_type public.media_type, p_tmdb_id integer, p_to text) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.list_items; o public.list_items;
begin
  perform 1 from public.lists where id = p_id and user_id = p_user for update;
  select x.* into i from public.list_items x join public.titles t on t.id = x.title_id where x.list_id = p_id and t.media_type = p_type and t.tmdb_id = p_tmdb_id
    and exists (select 1 from public.lists where id = p_id and user_id = p_user);
  if i.list_id is null or p_to not in ('up', 'down', 'top') then raise exception 'not_found'; end if;
  if p_to = 'top' then
    update public.list_items set place = (select min(place) from public.list_items where list_id = p_id) - 1 where list_id = p_id and title_id = i.title_id;
    return;
  end if;
  select * into o from public.list_items x where x.list_id = p_id and case p_to when 'up' then x.place < i.place else x.place > i.place end
    order by case p_to when 'up' then -x.place else x.place end limit 1;
  if o.list_id is null then return; end if;
  update public.list_items set place = case title_id when i.title_id then o.place else i.place end where list_id = p_id and title_id in (i.title_id, o.title_id);
end $$;

create function private.list_card(l public.lists) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'name', l.name, 'public', l.is_public, 'status', l.status, 'count', (select count(*) from public.list_items where list_id = l.id),
    'posters', (select coalesce(jsonb_agg(x.poster_path), '[]') from (select t.poster_path from public.list_items i join public.titles t on t.id = i.title_id where i.list_id = l.id and t.poster_path is not null order by i.place limit 4) x));
$$;

-- Everything on your own; only what's public and allowed on somebody else's.
create function public.lists_of(p_username text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.list_card(l) order by l.id desc), '[]') from public.lists l join public.profiles p on p.id = l.user_id
  where p.username = p_username and p.deleted_at is null and (p.id = (select auth.uid()) or (l.is_public and l.status = 'visible'));
$$;

-- For the "Add to a list" box on a title's page.
create function public.lists_for(p_type public.media_type, p_tmdb_id integer) returns table (id bigint, name text, has boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, exists (select 1 from public.list_items i join public.titles t on t.id = i.title_id where i.list_id = l.id and t.media_type = p_type and t.tmdb_id = p_tmdb_id)
  from public.lists l where l.user_id = (select auth.uid()) order by l.id desc;
$$;

create function public.get_list(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.list_card(l) || jsonb_build_object('about', l.about, 'owner', p.username, 'colour', p.colour, 'picture', (select poster_path from public.titles where id = p.picture_title),
    'mine', coalesce(p.id = (select auth.uid()), false),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('type', t.media_type, 'id', t.tmdb_id, 'name', t.name, 'poster', t.poster_path, 'year', t.year) order by i.place), '[]')
      from public.list_items i join public.titles t on t.id = i.title_id where i.list_id = l.id))
  from public.lists l join public.profiles p on p.id = l.user_id
  where l.id = p_id and p.deleted_at is null and (p.id = (select auth.uid()) or (l.is_public and (l.status = 'visible' or private.is_staff())));
$$;

create function public.report_list(p_user uuid, p_id bigint, p_reason text, p_details text) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select * into l from public.lists where id = p_id and is_public and status = 'visible';
  if l.id is null or p_reason not in ('spoiler', 'abuse', 'spam', 'other') then raise exception 'not_found'; end if;
  if l.user_id = p_user then raise exception 'own_list'; end if;
  perform private.spend(p_user, 'report', 15, interval '1 hour');
  insert into public.reports (reporter_id, target_type, target_id, reason, details) values (p_user, 'list', p_id::text, p_reason, nullif(btrim(p_details), ''))
  on conflict (reporter_id, target_type, target_id) do nothing;
end $$;

create function private.lists_waiting() returns table (id bigint, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, coalesce(o.at, l.shared_at) from public.lists l
  left join lateral (select min(created_at) as at from public.reports where target_type = 'list' and target_id = l.id::text and status = 'open') o on true
  where l.is_public and l.status <> 'removed' and (l.status = 'held' or o.at is not null);
$$;

create function public.mod_lists() returns table (id bigint, author text, name text, about text, status public.review_status, hold_reason text, titles text, reports jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'blocked'; end if;
  return query select l.id, p.username, l.name, l.about, l.status, l.hold_reason,
    (select string_agg(x.name, ', ') from (select t.name from public.list_items i join public.titles t on t.id = i.title_id where i.list_id = l.id order by i.place limit 12) x),
    (select coalesce(jsonb_agg(jsonb_build_object('reason', o.reason, 'details', o.details) order by o.id), '[]') from public.reports o where o.target_type = 'list' and o.target_id = l.id::text and o.status = 'open')
  from private.lists_waiting() w join public.lists l on l.id = w.id join public.profiles p on p.id = l.user_id order by w.at limit 100;
end $$;

create function public.mod_list(p_id bigint, p_remove boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  if not private.is_staff() or private.is_blocked(auth.uid()) then raise exception 'blocked'; end if;
  select * into l from public.lists where id = p_id and is_public for update;
  if l.id is null then raise exception 'not_found'; end if;
  if l.user_id = auth.uid() and not private.has_role('{superadmin}') then raise exception 'own_list'; end if;
  update public.lists set status = case when p_remove then 'removed' else 'visible' end::public.review_status, hold_reason = null where id = p_id;
  update public.reports set status = case when p_remove then 'actioned' else 'dismissed' end::public.report_status, handled_by = auth.uid(), handled_at = now()
    where target_type = 'list' and target_id = p_id::text and status = 'open';
end $$;

create function private.notice_list() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or auth.uid() = new.user_id then return null; end if;
  delete from private.notices where list_id = new.id;
  if new.status = 'removed' or old.status = 'held' then
    insert into private.notices (user_id, kind, list_id) values (new.user_id, case new.status when 'removed' then 'list_removed' else 'list_ok' end, new.id);
  end if;
  return null;
end $$;
create trigger notice_list after update on public.lists for each row when (old.status is distinct from new.status) execute function private.notice_list();

-- What moderation already did, now for lists too ------------------------

create or replace function private.bell(p_user uuid)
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
  select n.kind, n.at, n.seen_at is null, null, l.name, null, null, null, null
  from private.notices n join public.lists l on l.id = n.list_id where n.user_id = p_user and n.at > now() - interval '60 days'
  union all
  select 'follow', n.at, n.seen_at is null, p.username, null, null, null, null, null
  from private.notices n join public.profiles p on p.id = n.actor_id join public.follows f on f.follower_id = n.actor_id and f.followed_id = p_user
  where n.user_id = p_user and n.kind = 'follow' and n.at > now() - interval '60 days'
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

create or replace function public.give_strike(p_username text, p_rule text, p_note text, p_from text default null)
returns table (number integer, banned_until timestamptz)
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_number integer; v_ban bigint; v_until timestamptz; v_evidence text;
begin
  p := private.target_person(p_username, '{moderator,admin,superadmin}');
  if p_from ~ '^message:[0-9]{1,18}$' then
    select m.body into v_evidence from public.messages m where m.id = split_part(p_from, ':', 2)::bigint and m.user_id = p.id;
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

create or replace function private.undo(p_type text, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_type = 'strike' then
    update public.strikes set withdrawn_at = now() where id = p_id and withdrawn_at is null;
    update public.bans set lifted_at = now() where id = (select ban_id from public.strikes where id = p_id) and lifted_at is null;
  elsif p_type = 'ban' then
    update public.bans set lifted_at = now() where id = p_id and lifted_at is null;
  elsif p_type = 'review' then
    update public.reviews set status = 'visible', hold_reason = null where id = p_id and status = 'removed';
  elsif p_type = 'list' then
    update public.lists set status = 'visible', hold_reason = null where id = p_id and status = 'removed';
  end if;
end $$;

create or replace function public.make_appeal(p_type text, p_id bigint, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.strikes where p_type = 'strike' and id = p_id and user_id = auth.uid() and withdrawn_at is null
    union all select 1 from public.bans b where p_type = 'ban' and b.id = p_id and b.user_id = auth.uid() and b.lifted_at is null
      and not exists (select 1 from public.strikes k where k.ban_id = b.id)
    union all select 1 from public.reviews where p_type = 'review' and id = p_id and user_id = auth.uid() and status = 'removed'
    union all select 1 from public.lists where p_type = 'list' and id = p_id and user_id = auth.uid() and status = 'removed') then
    raise exception 'not_found';
  end if;
  insert into public.appeals (user_id, target_type, target_id, body) values (auth.uid(), p_type, p_id, btrim(p_body));
exception when unique_violation then raise exception 'already_appealed';
end $$;

create or replace function private.judge(a public.appeals) returns uuid
language sql stable security definer set search_path = '' as $$
  select case a.target_type
    when 'strike' then (select issued_by from public.strikes where id = a.target_id)
    when 'ban' then (select issued_by from public.bans where id = a.target_id)
    else (select l.actor_id from public.audit_log l where l.target_table = a.target_type || 's' and l.target_id = a.target_id::text
      and l.after ->> 'status' = 'removed' and l.before ->> 'status' <> 'removed' order by l.id desc limit 1) end;
$$;

create or replace function public.mod_appeals()
returns table (id bigint, username text, kind text, rule text, note text, evidence text, body text, created_at timestamptz, judge text, can_decide boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  return query
  select a.id, p.username, a.target_type, k.rule, coalesce(k.note, b.reason), coalesce(k.evidence, r.body, concat_ws(E'\n', l.name, nullif(l.about, ''))), a.body, a.created_at, j.username,
    a.user_id <> auth.uid() and (private.has_role('{superadmin}') or j.id is distinct from auth.uid())
  from public.appeals a join public.profiles p on p.id = a.user_id
  left join public.strikes k on a.target_type = 'strike' and k.id = a.target_id
  left join public.bans b on a.target_type = 'ban' and b.id = a.target_id
  left join public.reviews r on a.target_type = 'review' and r.id = a.target_id
  left join public.lists l on a.target_type = 'list' and l.id = a.target_id
  left join public.profiles j on j.id = private.judge(a)
  where a.status = 'open' order by a.id limit 100;
end $$;

create or replace function public.my_standing()
returns table (kind text, id bigint, rule text, note text, evidence text, number integer, ends_at timestamptz, over boolean, undone boolean,
  created_at timestamptz, appeal text, reply text)
language sql stable security definer set search_path = '' as $$
  select x.*, a.status, a.reply from (
    select 'strike' as kind, k.id, k.rule, k.note, k.evidence, k.number, b.ends_at,
      k.created_at <= now() - make_interval(days => s.strike_days), k.withdrawn_at is not null, k.created_at
    from public.strikes k left join public.bans b on b.id = k.ban_id cross join public.moderation_settings s
    where k.user_id = (select auth.uid())
    union all
    select 'ban', b.id, null, b.reason, null, null, b.ends_at, coalesce(b.ends_at <= now(), false), b.lifted_at is not null, b.starts_at
    from public.bans b where b.user_id = (select auth.uid()) and not exists (select 1 from public.strikes k where k.ban_id = b.id)
    union all
    select 'review', r.id, null, t.name || case when r.season_number is null then '' else ', season ' || r.season_number end, r.body, null, null, false,
      r.status <> 'removed', coalesce(r.edited_at, r.created_at)
    from public.reviews r join public.titles t on t.id = r.title_id
    where r.user_id = (select auth.uid()) and (r.status = 'removed' or exists (select 1 from public.appeals q where q.target_type = 'review' and q.target_id = r.id))
    union all
    select 'list', l.id, null, l.name, nullif(l.about, ''), null, null, false, l.status <> 'removed', coalesce(l.shared_at, l.created_at) from public.lists l
    where l.user_id = (select auth.uid()) and (l.status = 'removed' or exists (select 1 from public.appeals q where q.target_type = 'list' and q.target_id = l.id))
  ) as x (kind, id, rule, note, evidence, number, ends_at, over, undone, created_at)
  left join public.appeals a on a.target_type = x.kind and a.target_id = x.id
  order by x.created_at desc limit 100;
$$;

drop function public.mod_overview();
drop function public.mod_waiting();
drop function private.waiting();

create or replace function private.waiting() returns table (reviews bigint, messages bigint, lists bigint, appeals bigint, oldest timestamptz)
language sql stable security definer set search_path = '' as $$
  with rep as (select target_type, target_id, min(created_at) as at from public.reports where status = 'open' group by 1, 2),
  rv as (select coalesce(rep.at, r.votes_frozen_at, r.edited_at, r.created_at) as at from public.reviews r
    left join rep on rep.target_type = 'review' and rep.target_id = r.id::text
    where r.status <> 'removed' and ((r.status = 'held' and r.deleted_at is null) or rep.at is not null or r.votes_frozen_at is not null)),
  ms as (select coalesce(rep.at, m.created_at) as at from public.messages m
    left join rep on rep.target_type = 'message' and rep.target_id = m.id::text
    where m.status = 'held' or (rep.at is not null and m.status = 'visible')),
  ls as (select at from private.lists_waiting()),
  ap as (select created_at as at from public.appeals where status = 'open')
  select (select count(*) from rv), (select count(*) from ms), (select count(*) from ls), (select count(*) from ap),
    (select min(at) from (select at from rv union all select at from ms union all select at from ls union all select at from ap) x);
$$;

create or replace function public.mod_waiting() returns bigint
language sql stable security definer set search_path = '' as $$
  select case when private.has_role('{moderator,admin,superadmin}') then (select w.reviews + w.messages + w.lists + w.appeals from private.waiting() w) else 0 end;
$$;

create or replace function public.mod_overview()
returns table (reviews bigint, messages bigint, lists bigint, appeals bigint, oldest timestamptz, members bigint, new_members bigint, active bigint,
  messages_week bigint, reviews_week bigint, rooms_open bigint, rooms_gathering bigint, opened_by_asks bigint, opened_by_staff bigint, bans bigint, invite_only boolean, rooms_enabled boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  return query select w.*,
    (select count(*) from public.profiles p where p.deleted_at is null),
    (select count(*) from public.profiles p where p.deleted_at is null and p.created_at > now() - interval '7 days'),
    (select count(distinct u) from (
      select m.user_id as u from public.messages m where m.created_at > now() - interval '7 days'
      union all select r.user_id from public.reviews r where r.created_at > now() - interval '7 days'
      union all select e.user_id from public.seen e where e.seen_at > now() - interval '7 days') x),
    (select count(*) from public.messages m where m.created_at > now() - interval '7 days'),
    (select count(*) from public.reviews r where r.created_at > now() - interval '7 days'),
    (select count(*) from public.rooms r where private.room_state(r) = 'open'),
    (select count(*) from public.rooms r where r.status = 'gathering'),
    (select count(*) from public.rooms r where r.opened_at is not null and r.opened_by is null),
    (select count(*) from public.rooms r where r.opened_by is not null),
    (select count(distinct b.user_id) from public.bans b where b.lifted_at is null and (b.ends_at is null or b.ends_at > now())),
    s.invite_only, s.rooms_enabled
  from private.waiting() w, public.moderation_settings s;
end $$;

-- Leaving, and your copy ----------------------------------------------

create function private.erase_people() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows where follower_id = new.id or followed_id = new.id;
  delete from private.notices where actor_id = new.id;
  update public.reports r set status = 'dismissed', handled_at = now() where r.status = 'open' and r.target_type = 'list' and r.target_id in (select id::text from public.lists where user_id = new.id);
  delete from public.lists where user_id = new.id;
  return null;
end $$;
create trigger erase_people after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_people();

create function private.people_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'people_you_follow', (select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'since', f.at) order by f.at), '[]') from public.follows f join public.profiles p on p.id = f.followed_id where f.follower_id = auth.uid()),
    'people_who_follow_you', (select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'since', f.at) order by f.at), '[]') from public.follows f join public.profiles p on p.id = f.follower_id where f.followed_id = auth.uid()),
    'lists', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'about', l.about, 'public', l.is_public, 'made', l.created_at,
      'titles', (select coalesce(jsonb_agg(t.name order by i.place), '[]') from public.list_items i join public.titles t on t.id = i.title_id where i.list_id = l.id)) order by l.id), '[]') from public.lists l where l.user_id = auth.uid()));
$$;
create or replace function public.my_data() returns jsonb
language sql stable security definer set search_path = '' as $$ select private.base_data() || private.extra_data() || private.bell_data() || private.people_data(); $$;

-- Access --------------------------------------------------------------

alter table public.follows enable row level security;
alter table public.lists enable row level security;
alter table public.list_items enable row level security;
revoke all on public.follows, public.lists, public.list_items from anon, authenticated, service_role;
grant select on public.follows, public.lists, public.list_items to service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname as name from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'set_follow', 'save_list', 'delete_list', 'put_on_list', 'move_on_list', 'report_list',
    'block_person', 'drop_follower', 'how_we_stand', 'my_people', 'my_feed', 'lists_for', 'mod_lists', 'mod_list', 'mod_waiting', 'mod_overview', 'lists_of', 'get_list') loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f.sig);
    if f.name in ('set_follow', 'save_list', 'delete_list', 'put_on_list', 'move_on_list', 'report_list') then execute format('grant execute on function %s to service_role', f.sig);
    elsif f.name in ('lists_of', 'get_list') then execute format('grant execute on function %s to anon, authenticated', f.sig);
    else execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
