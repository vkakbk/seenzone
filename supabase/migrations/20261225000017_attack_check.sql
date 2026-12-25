-- What going through the site like an attacker turned up.

-- Names ---------------------------------------------------------------

-- Someone who asked to join a day ago or more and never entered the code. They don't get to keep a name from everyone else.
create function private.never_came(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users where id = p_user and email_confirmed_at is null and last_sign_in_at is null and created_at < now() - interval '1 day');
$$;
create or replace function private.name_free(p_name text, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name !~ '^(deleted|unused)_'
    and not exists (select 1 from public.profiles where username = p_name and id is distinct from p_user and not private.never_came(id))
    and not exists (select 1 from private.old_names where username = p_name and until > now() and user_id is distinct from p_user);
$$;
create function private.free_name(p_name text) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set username = 'unused_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) where username = p_name and private.never_came(id);
$$;
create or replace function private.create_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_invite bigint;
begin
  if coalesce(new.raw_user_meta_data ->> 'adult_confirmed', '') <> 'true' then
    raise exception 'Age confirmation is required';
  end if;
  if private.email_blocked(new.email) then
    raise exception 'Disposable email addresses are not allowed';
  end if;
  if private.email_banned(new.email) then raise exception 'This address is banned'; end if;
  perform private.free_name(new.raw_user_meta_data ->> 'username');
  if not private.name_free(new.raw_user_meta_data ->> 'username', new.id) then raise exception 'That username is taken'; end if;
  if (select invite_only from public.moderation_settings) then
    -- One statement, so two people can't share the last use.
    update public.invites set uses = uses + 1
    where code = upper(btrim(new.raw_user_meta_data ->> 'invite')) and revoked_at is null and expires_at > now() and uses < max_uses
    returning id into v_invite;
    if v_invite is null then raise exception 'An invite is required'; end if;
  end if;
  insert into public.profiles (id, username, adult_confirmed_at, invite_id)
  values (new.id, new.raw_user_meta_data ->> 'username', now(), v_invite);
  return new;
end $$;
create or replace function public.change_username(p_user uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_days integer;
begin
  select * into p from public.profiles where id = p_user for update;
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if p_username is null or p_username !~ '^[a-z0-9_]{3,20}$' then raise exception 'bad_name'; end if;
  if p_username = p.username then raise exception 'same_name'; end if;
  select rename_days into v_days from public.moderation_settings;
  if p.username_changed_at > now() - make_interval(days => v_days) then raise exception 'too_soon'; end if;
  perform private.free_name(p_username);
  if not private.name_free(p_username, p_user) then raise exception 'taken'; end if;
  delete from private.old_names where username = p_username or until <= now();
  insert into private.old_names (username, user_id, until) values (p.username, p_user, now() + make_interval(days => v_days))
    on conflict (username) do update set user_id = excluded.user_id, until = excluded.until;
  update public.profiles set username = p_username, username_changed_at = now() where id = p_user;
exception when unique_violation then raise exception 'taken';
end $$;

-- Joining with your own name again only skips the check while the first try is unfinished.
-- Before, trying a name with someone's address showed whether the two belonged together.
create or replace function public.username_taken(p_username text, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not private.name_free(p_username, (select id from auth.users where lower(email) = lower(p_email) and email_confirmed_at is null limit 1));
$$;

-- Fewer doors ---------------------------------------------------------

-- Nothing on the site reads these directly. Left open, a banned person could see which moderator it was,
-- and any moderator could see who had reported whom.
revoke all on public.bans, public.reports, public.audit_log, public.moderation_settings from anon, authenticated;
drop policy "own bans or staff" on public.bans;
drop policy "staff read reports" on public.reports;
drop policy "staff read audit log" on public.audit_log;
drop policy "staff read settings" on public.moderation_settings;
revoke usage on schema private from public, anon;

-- The bell, on every page ---------------------------------------------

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
      -- The same rule as private.can_read_room, worked out for all the rooms at once.
      select q.id from public.rooms q cross join public.moderation_settings s
      where s.rooms_enabled and q.status in ('open', 'quiet', 'locked') and not (select private.is_blocked(p_user))
        and q.id in (select distinct m2.room_id from private.notices n2 join public.messages m2 on m2.id = n2.message_id
          where n2.user_id = p_user and n2.kind = 'reply' and n2.at > now() - interval '60 days')
        and (private.has_seen_room(p_user, q) or exists (select 1 from public.room_warnings w where w.room_id = q.id and w.user_id = p_user)))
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

-- Your year -----------------------------------------------------------

-- Sometimes the database guessed badly and this took ten times as long. Starting from your own rows leaves nothing to guess.
create or replace function private.my_watches(p_from date, p_to date)
returns table (title_id bigint, media_type public.media_type, season integer, episode integer, day date, again boolean)
language sql stable security definer set search_path = '' as $$
  select s.title_id, s.media_type, s.season_number, s.episode_number, s.watched_on, false from public.seen s
    where s.user_id = (select auth.uid()) and s.watched_on >= p_from and s.watched_on < p_to
  union all
  select s.title_id, s.media_type, s.season_number, s.episode_number, r.watched_on, true from public.seen s cross join lateral (select x.watched_on from public.rewatches x where x.seen_id = s.id and x.watched_on >= p_from and x.watched_on < p_to offset 0) r
    where s.user_id = (select auth.uid());
$$;
create or replace function public.my_year(p_year integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select w.title_id, extract(month from w.day)::integer as month, count(*) as times, count(*) filter (where w.again) as again, min(w.day) as first
    from private.my_watches(make_date(p_year, 1, 1), make_date(p_year + 1, 1, 1)) w group by 1, 2),
  stars as materialized (select g.title_id, round(avg(g.value), 1) as value from public.ratings g where g.user_id = (select auth.uid()) group by 1)
  select jsonb_build_object(
    'reviews', (select count(*) from public.reviews r where r.user_id = (select auth.uid()) and r.status = 'visible' and r.deleted_at is null
      and r.created_at >= make_timestamptz(p_year, 1, 1, 0, 0, 0, 'UTC') and r.created_at < make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'UTC')),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('type', t.media_type, 'id', t.tmdb_id, 'name', t.name, 'poster', t.poster_path, 'year', t.year, 'month', m.month, 'times', m.times, 'again', m.again, 'first', m.first,
      'minutes', t.minutes, 'kinds', t.kinds, 'makers', t.makers, 'known', coalesce(t.facts_at > now() - interval '90 days', false),
      'rating', x.value) order by m.first, t.id), '[]')
      from mine m join public.titles t on t.id = m.title_id left join stars x on x.title_id = t.id));
$$;

-- Access --------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
