-- Controls over your own account, and star ratings.

alter table public.profiles add column username_changed_at timestamptz;
alter table public.moderation_settings
  add column rename_days integer not null default 30 check (rename_days > 0),        -- between username changes, and how long an old name is held
  add column ratings_to_show integer not null default 5 check (ratings_to_show > 0); -- people needed before a Seenzone score appears

-- A name someone just gave up, so nobody can step into it.
create table private.old_names (username text primary key, user_id uuid not null, until timestamptz not null);
-- A banned person who deletes their account can't join again with the same address until the ban ends. Only a fingerprint is kept.
create table private.banned_emails (fingerprint bytea primary key, until timestamptz); -- null: for good

create table public.ratings (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  title_id bigint not null,
  media_type public.media_type not null,
  season_number integer,
  value smallint not null check (value between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (title_id, media_type) references public.titles (id, media_type),
  constraint rating_shape check (
    (media_type = 'movie' and season_number is null)
    or (media_type = 'tv' and season_number is not null and season_number >= 0)
  ),
  constraint one_rating_each unique nulls not distinct (user_id, title_id, season_number)
);
create index ratings_title_idx on public.ratings (title_id, media_type, season_number);

-- While an account is being erased, the log notes what went but not what it said.
create or replace function private.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return null; end if;
  if current_setting('seenzone.erasing', true) = 'on' then
    insert into public.audit_log (action, target_table, target_id, before)
    values ('erase', tg_table_name, to_jsonb(old) ->> 'id', jsonb_strip_nulls(jsonb_build_object('user_id', to_jsonb(old) ->> 'user_id')));
    return null;
  end if;
  insert into public.audit_log (actor_id, action, target_table, target_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name,
    coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id', 'settings'), to_jsonb(old), to_jsonb(new));
  return null;
end $$;

-- Names and addresses -------------------------------------------------

create function private.name_free(p_name text, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name !~ '^deleted_'
    and not exists (select 1 from public.profiles where username = p_name and id is distinct from p_user)
    and not exists (select 1 from private.old_names where username = p_name and until > now() and user_id is distinct from p_user);
$$;

create or replace function public.username_taken(p_username text, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not private.name_free(p_username, (select id from auth.users where lower(email) = lower(p_email) limit 1));
$$;

create function private.email_banned(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.banned_emails where fingerprint = sha256(convert_to(lower(p_email), 'UTF8')) and (until is null or until > now()));
$$;
create function public.email_banned(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$ select private.email_banned(p_email); $$;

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

-- The same address rules hold when someone changes theirs, even straight through the auth API.
create function private.check_new_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_new text;
begin
  if current_setting('seenzone.erasing', true) = 'on' then return new; end if;
  foreach v_new in array array[
    case when new.email is distinct from old.email then new.email end,
    case when new.email_change is distinct from old.email_change then new.email_change end]
  loop
    if coalesce(v_new, '') = '' then continue; end if;
    if private.email_blocked(v_new) then raise exception 'Disposable email addresses are not allowed'; end if;
    if private.email_banned(v_new) or private.is_blocked(new.id) then raise exception 'This account cannot use that address'; end if;
  end loop;
  return new;
end $$;
create trigger check_new_email before update on auth.users
  for each row when (new.email is distinct from old.email or new.email_change is distinct from old.email_change)
  execute function private.check_new_email();

create function public.change_username(p_user uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_days integer;
begin
  select * into p from public.profiles where id = p_user for update;
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if p_username is null or p_username !~ '^[a-z0-9_]{3,20}$' then raise exception 'bad_name'; end if;
  if p_username = p.username then raise exception 'same_name'; end if;
  select rename_days into v_days from public.moderation_settings;
  if p.username_changed_at > now() - make_interval(days => v_days) then raise exception 'too_soon'; end if;
  if not private.name_free(p_username, p_user) then raise exception 'taken'; end if;
  delete from private.old_names where username = p_username or until <= now();
  insert into private.old_names (username, user_id, until) values (p.username, p_user, now() + make_interval(days => v_days))
    on conflict (username) do update set user_id = excluded.user_id, until = excluded.until;
  update public.profiles set username = p_username, username_changed_at = now() where id = p_user;
exception when unique_violation then raise exception 'taken';
end $$;

create function public.my_account() returns table (created_at timestamptz, rename_from timestamptz, new_email text)
language sql stable security definer set search_path = '' as $$
  select p.created_at, case when p.username_changed_at + make_interval(days => s.rename_days) > now() then p.username_changed_at + make_interval(days => s.rename_days) end,
    nullif(u.email_change, '')
  from public.profiles p join auth.users u on u.id = p.id, public.moderation_settings s where p.id = (select auth.uid());
$$;

-- So a moderator can follow someone who changes their name.
create function public.past_names(p_username text) returns setof text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  return query select l.before ->> 'username' from public.audit_log l join public.profiles p on p.id::text = l.target_id
  where l.target_table = 'profiles' and p.username = p_username and l.before ->> 'username' <> l.after ->> 'username' order by l.id desc limit 20;
end $$;

-- Leaving -------------------------------------------------------------

-- Everything you wrote and did goes. What stays is an empty profile under a random name, so strikes and
-- bans, and decisions made by staff, still point at someone.
create function public.delete_account(p_user uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; m record;
begin
  select * into p from public.profiles where id = p_user and deleted_at is null for update;
  if p.id is null then raise exception 'not_found'; end if;
  if p.username is distinct from p_username then raise exception 'wrong_name'; end if;
  if p.role = 'superadmin' and not exists (select 1 from public.profiles where role = 'superadmin' and deleted_at is null and id <> p_user) then
    raise exception 'last_superadmin';
  end if;
  perform set_config('seenzone.erasing', 'on', true);

  if private.is_blocked(p_user) then
    insert into private.banned_emails (fingerprint, until)
    select sha256(convert_to(lower(u.email), 'UTF8')), case when bool_or(b.ends_at is null) then null else max(b.ends_at) end
    from auth.users u join public.bans b on b.user_id = u.id
    where u.id = p_user and b.lifted_at is null and (b.ends_at is null or b.ends_at > now()) group by u.email
    on conflict (fingerprint) do update set until = excluded.until;
  end if;

  update public.reports r set status = 'dismissed', handled_at = now() where r.status = 'open' and (
    (r.target_type = 'message' and r.target_id in (select x.id::text from public.messages x where x.user_id = p_user))
    or (r.target_type = 'review' and r.target_id in (select x.id::text from public.reviews x where x.user_id = p_user)));
  update public.reports set details = null where reporter_id = p_user;
  delete from public.appeals where user_id = p_user;
  update public.strikes set evidence = null where user_id = p_user;
  delete from public.ratings where user_id = p_user;
  delete from public.seen where user_id = p_user;
  delete from public.review_votes v where v.user_id = p_user or v.review_id in (select id from public.reviews where user_id = p_user);
  delete from public.reviews where user_id = p_user;
  -- Take recent messages off any screen that's open right now.
  for m in select id, room_id from public.messages where user_id = p_user and created_at > now() - interval '1 day' order by id desc limit 200 loop
    perform private.tell_room(m.room_id, 'remove', jsonb_build_object('id', m.id));
  end loop;
  delete from public.messages where user_id = p_user;
  delete from realtime.messages where payload ->> 'username' = p.username and topic like 'room:%';
  delete from public.room_asks where user_id = p_user;
  delete from public.room_warnings where user_id = p_user;
  delete from public.user_blocks where user_id = p_user or blocked_id = p_user;
  delete from private.action_log where user_id = p_user;
  delete from private.old_names where user_id = p_user;
  update public.profiles set username = 'deleted_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), role = 'member',
    invite_id = null, username_changed_at = null, deleted_at = now() where id = p_user;

  delete from auth.sessions where user_id = p_user;
  delete from auth.identities where user_id = p_user;
  delete from auth.one_time_tokens where user_id = p_user;
  delete from auth.audit_log_entries where payload ->> 'actor_id' = p_user::text;
  update auth.users set email = null, email_change = '', email_change_token_new = '', email_change_token_current = '', confirmation_token = '',
    recovery_token = '', encrypted_password = null, raw_user_meta_data = '{}', raw_app_meta_data = '{}', last_sign_in_at = null, deleted_at = now()
  where id = p_user;
  perform set_config('seenzone.erasing', '', true);
end $$;

-- Ratings -------------------------------------------------------------

create function public.rate(p_user uuid, p_type public.media_type, p_tmdb_id integer, p_season integer, p_value integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select id into v_title from public.titles where media_type = p_type and tmdb_id = p_tmdb_id;
  if p_value is null then
    delete from public.ratings where user_id = p_user and title_id = v_title and season_number is not distinct from p_season;
    return;
  end if;
  if not exists (select 1 from public.seen where user_id = p_user and title_id = v_title and season_number is not distinct from p_season) then
    raise exception 'not_seen';
  end if;
  perform private.spend(p_user, 'rate', 60, interval '10 minutes');
  insert into public.ratings (user_id, title_id, media_type, season_number, value) values (p_user, v_title, p_type, p_season, p_value)
  on conflict on constraint one_rating_each do update set value = excluded.value, updated_at = now();
end $$;

-- You can't keep a rating for something you no longer say you've seen.
create function private.drop_unseen_ratings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.ratings r where r.user_id = old.user_id and r.title_id = old.title_id and r.season_number is not distinct from old.season_number
    and not exists (select 1 from public.seen s where s.user_id = old.user_id and s.title_id = old.title_id and s.season_number is not distinct from old.season_number);
  return null;
end $$;
create trigger drop_unseen_ratings after delete on public.seen for each row execute function private.drop_unseen_ratings();

-- One person counts once, however many seasons they rated. Brand new and banned accounts don't count.
-- With no season, a show's score covers all its seasons.
create function public.title_score(p_type public.media_type, p_tmdb_id integer, p_season integer)
returns table (score numeric, people bigint, needed integer, mine integer)
language sql stable security definer set search_path = '' as $$
  with r as (
    select x.user_id, x.value, x.season_number from public.ratings x join public.titles t on t.id = x.title_id
    where t.media_type = p_type and t.tmdb_id = p_tmdb_id and (p_season is null or x.season_number = p_season)
  ), each as (
    select r.user_id, avg(r.value) as value from r join public.profiles p on p.id = r.user_id, public.moderation_settings s
    where p.created_at <= now() - make_interval(hours => s.new_account_hours) and not private.is_blocked(r.user_id) group by r.user_id
  )
  select case when count(e.value) >= s.ratings_to_show then round(avg(e.value), 1) end, count(e.value), s.ratings_to_show,
    (select r.value::integer from r where r.user_id = (select auth.uid()) and r.season_number is not distinct from p_season)
  from public.moderation_settings s left join each e on true group by s.ratings_to_show;
$$;

drop function public.list_reviews(public.media_type, integer, integer, text, integer, integer);
create function public.list_reviews(
  p_type public.media_type, p_tmdb_id integer, p_season integer, p_sort text, p_limit integer, p_offset integer
) returns table (id bigint, username text, body text, spoiler boolean, created_at timestamptz, edited boolean,
  score integer, frozen boolean, my_vote integer, mine boolean, rating integer, total bigint)
language sql stable security definer set search_path = '' as $$
  with found as (
    select r.*, p.username, case when r.votes_frozen_at is null then private.score(r.id) end as score
    from public.reviews r
    join public.titles t on t.id = r.title_id
    join public.profiles p on p.id = r.user_id
    where t.media_type = p_type and t.tmdb_id = p_tmdb_id and r.season_number is not distinct from p_season
      and r.status = 'visible' and r.deleted_at is null and p.deleted_at is null
  )
  select f.id, f.username, f.body, f.spoiler, f.created_at, f.edited_at is not null, f.score,
    f.votes_frozen_at is not null, coalesce(v.value, 0)::integer, f.user_id is not distinct from (select auth.uid()),
    (select g.value::integer from public.ratings g where g.user_id = f.user_id and g.title_id = f.title_id and g.season_number is not distinct from f.season_number),
    count(*) over ()
  from found f left join public.review_votes v on v.review_id = f.id and v.user_id = (select auth.uid())
  order by case when p_sort = 'new' then null else coalesce(f.score, 0) end desc nulls last, f.created_at desc, f.id desc
  limit least(p_limit, 50) offset p_offset;
$$;

-- Your copy -----------------------------------------------------------

create function public.my_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as id),
  named as (select t.id, t.name || case when t.year is null then '' else ' (' || t.year || ')' end as name from public.titles t)
  select jsonb_build_object(
    'account', (select jsonb_build_object('username', p.username, 'email', u.email, 'role', p.role, 'joined', p.created_at, 'confirmed_adult', p.adult_confirmed_at,
      'username_changed', p.username_changed_at, 'invite', i.code) from public.profiles p join auth.users u on u.id = p.id left join public.invites i on i.id = p.invite_id, me where p.id = me.id),
    'sign_ins', (select coalesce(jsonb_agg(jsonb_build_object('at', s.created_at, 'address', host(s.ip), 'browser', s.user_agent) order by s.created_at), '[]') from auth.sessions s, me where s.user_id = me.id),
    'seen', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', n.name, 'season', s.season_number, 'episode', s.episode_number, 'marked', s.seen_at)) order by s.id), '[]')
      from public.seen s join named n on n.id = s.title_id, me where s.user_id = me.id),
    'ratings', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', n.name, 'season', r.season_number, 'stars_out_of_10', r.value, 'at', r.updated_at)) order by r.id), '[]')
      from public.ratings r join named n on n.id = r.title_id, me where r.user_id = me.id),
    'reviews', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', n.name, 'season', r.season_number, 'text', r.body, 'spoiler', r.spoiler, 'status', r.status,
      'posted', r.created_at, 'edited', r.edited_at, 'deleted', r.deleted_at)) order by r.id), '[]') from public.reviews r join named n on n.id = r.title_id, me where r.user_id = me.id),
    'votes', (select coalesce(jsonb_agg(jsonb_build_object('review_of', n.name, 'vote', case v.value when 1 then 'up' else 'down' end, 'at', v.cast_at) order by v.cast_at), '[]')
      from public.review_votes v join public.reviews r on r.id = v.review_id join named n on n.id = r.title_id, me where v.user_id = me.id and v.value <> 0),
    'messages', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('room', n.name, 'season', o.season_number, 'episode', o.episode_number, 'text', m.body, 'status', m.status, 'at', m.created_at)) order by m.id), '[]')
      from public.messages m join public.rooms o on o.id = m.room_id join named n on n.id = o.title_id, me where m.user_id = me.id),
    'rooms_asked_for', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('room', n.name, 'season', o.season_number, 'episode', o.episode_number, 'at', a.asked_at)) order by a.asked_at), '[]')
      from public.room_asks a join public.rooms o on o.id = a.room_id join named n on n.id = o.title_id, me where a.user_id = me.id),
    'spoiler_warnings_accepted', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('room', n.name, 'season', o.season_number, 'episode', o.episode_number, 'at', a.accepted_at)) order by a.accepted_at), '[]')
      from public.room_warnings a join public.rooms o on o.id = a.room_id join named n on n.id = o.title_id, me where a.user_id = me.id),
    'people_blocked', (select coalesce(jsonb_agg(p.username order by p.username), '[]') from public.user_blocks b join public.profiles p on p.id = b.blocked_id, me where b.user_id = me.id),
    'reports_sent', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('about', r.target_type, 'reason', r.reason, 'details', r.details, 'status', r.status, 'at', r.created_at)) order by r.id), '[]')
      from public.reports r, me where r.reporter_id = me.id),
    'strikes', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('number', k.number, 'rule', k.rule, 'note', k.note, 'what_you_posted', k.evidence, 'at', k.created_at, 'withdrawn', k.withdrawn_at)) order by k.id), '[]')
      from public.strikes k, me where k.user_id = me.id),
    'bans', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('reason', b.reason, 'from', b.starts_at, 'until', b.ends_at, 'lifted', b.lifted_at)) order by b.id), '[]') from public.bans b, me where b.user_id = me.id),
    'mutes', (select coalesce(jsonb_agg(jsonb_build_object('from', x.created_at, 'until', x.until) order by x.id), '[]') from public.mutes x, me where x.user_id = me.id),
    'appeals', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('about', a.target_type, 'text', a.body, 'status', a.status, 'reply', a.reply, 'at', a.created_at)) order by a.id), '[]') from public.appeals a, me where a.user_id = me.id)
  ) from me where me.id is not null;
$$;

-- Access --------------------------------------------------------------

alter table public.ratings enable row level security;
revoke all on public.ratings from anon, authenticated, service_role;
grant select on public.ratings to service_role;
revoke all on private.old_names, private.banned_emails from anon, authenticated, service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.email_banned(text), public.change_username(uuid, text), public.my_account(), public.past_names(text), public.delete_account(uuid, text),
  public.rate(uuid, public.media_type, integer, integer, integer), public.title_score(public.media_type, integer, integer), public.my_data(),
  public.list_reviews(public.media_type, integer, integer, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.email_banned(text), public.change_username(uuid, text), public.delete_account(uuid, text),
  public.rate(uuid, public.media_type, integer, integer, integer) to service_role;
grant execute on function public.title_score(public.media_type, integer, integer), public.list_reviews(public.media_type, integer, integer, text, integer, integer) to anon, authenticated;
grant execute on function public.my_account(), public.past_names(text), public.my_data() to authenticated;
