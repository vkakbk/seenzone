-- Act 4: closed beta. Strikes, bans and appeals, invites, trusted moderators, featured releases.

alter table public.moderation_settings
  add column invite_only boolean not null default false,
  add column strike_days integer not null default 90 check (strike_days > 0); -- how long a strike counts

alter table public.rooms add column opened_by uuid references public.profiles (id) on delete restrict; -- null: opened by asks
create index rooms_opened_by_idx on public.rooms (opened_by);
-- Rooms opened before this was tracked: the log knows who did it.
update public.rooms r set opened_by = (select l.actor_id from public.audit_log l where l.target_table = 'rooms' and l.target_id = r.id::text
  and l.before ->> 'opened_at' is null and l.after ->> 'opened_at' is not null order by l.id limit 1) where r.opened_at is not null;

create table public.strikes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  issued_by uuid not null references public.profiles (id) on delete restrict,
  rule text not null check (rule in ('abuse', 'threats', 'spoiler', 'spam', 'piracy', 'votes', 'other')),
  note text not null check (length(btrim(note)) between 3 and 500), -- the person can read this
  evidence text check (length(evidence) <= 4000),                   -- what they wrote, as it was
  number integer not null,
  ban_id bigint references public.bans (id) on delete restrict,
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  seen_at timestamptz
);
create index strikes_user_idx on public.strikes (user_id, created_at);
create index strikes_issuer_idx on public.strikes (issued_by);
create index strikes_ban_idx on public.strikes (ban_id);

create table public.appeals (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  target_type text not null check (target_type in ('strike', 'ban', 'review')),
  target_id bigint not null,
  body text not null check (length(btrim(body)) between 10 and 1000),
  status text not null default 'open' check (status in ('open', 'upheld', 'overturned')),
  reply text check (length(reply) <= 500),
  decided_by uuid references public.profiles (id) on delete restrict,
  decided_at timestamptz,
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (target_type, target_id) -- one appeal each, and the answer is final
);
create index appeals_user_idx on public.appeals (user_id);
create index appeals_decider_idx on public.appeals (decided_by);

create table public.invites (
  id bigint generated always as identity primary key,
  code text not null unique,
  note text not null default '' check (length(note) <= 100),
  max_uses integer not null check (max_uses between 1 and 500),
  uses integer not null default 0,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz,
  check (uses <= max_uses)
);
create index invites_creator_idx on public.invites (created_by);
alter table public.profiles add column invite_id bigint references public.invites (id) on delete restrict;
create index profiles_invite_idx on public.profiles (invite_id);

create table public.featured_titles (
  id bigint generated always as identity primary key,
  title_id bigint not null unique references public.titles (id) on delete restrict,
  created_at timestamptz not null default now()
);

create trigger audit_strikes after insert or update or delete on public.strikes for each row execute function private.write_audit();
create trigger audit_appeals after update or delete on public.appeals for each row execute function private.write_audit();
create trigger audit_invites after insert or update or delete on public.invites for each row execute function private.write_audit();
create trigger audit_featured after insert or delete on public.featured_titles for each row execute function private.write_audit();

-- Joining -------------------------------------------------------------

create function private.invite_works(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.invites where code = upper(btrim(p_code)) and revoked_at is null and expires_at > now() and uses < max_uses);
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

create function public.invite_required() returns boolean
language sql stable security definer set search_path = '' as $$ select invite_only from public.moderation_settings; $$;

create function public.invite_works(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$ select private.invite_works(p_code); $$;

create function public.create_invite(p_note text, p_uses integer) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  if p_uses is null or p_uses not between 1 and 500 then raise exception 'not_found'; end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.invites (code, note, max_uses, created_by) values (v_code, left(coalesce(btrim(p_note), ''), 100), p_uses, auth.uid());
  return v_code;
end $$;

create function public.revoke_invite(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  update public.invites set revoked_at = now() where id = p_id and revoked_at is null;
end $$;

create function public.list_invites()
returns table (id bigint, code text, note text, uses integer, max_uses integer, expires_at timestamptz, works boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  return query select i.id, i.code, i.note, i.uses, i.max_uses, i.expires_at, private.invite_works(i.code)
  from public.invites i order by i.id desc limit 100;
end $$;

create function public.set_invite_only(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  update public.moderation_settings set invite_only = p_on where only_row;
end $$;

-- Strikes and bans ----------------------------------------------------

-- Finds the person a moderator wants to act on, and checks they're allowed to.
create function private.target_person(p_username text, p_roles public.app_role[]) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  if not private.has_role(p_roles) then raise exception 'blocked'; end if;
  select * into p from public.profiles where username = p_username and deleted_at is null for update;
  if p.id is null then raise exception 'not_found'; end if;
  if p.id = auth.uid() or p.role = 'superadmin' then raise exception 'staff_target'; end if;
  if p.role <> 'member' and not private.has_role('{superadmin}') then raise exception 'staff_target'; end if;
  return p;
end $$;

create function private.live_strikes(p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.strikes k, public.moderation_settings s
  where k.user_id = p_user and k.withdrawn_at is null and k.created_at > now() - make_interval(days => s.strike_days);
$$;

-- The ladder: a warning, one day, seven days, then for good.
create function public.give_strike(p_username text, p_rule text, p_note text, p_from text default null)
returns table (number integer, banned_until timestamptz)
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_number integer; v_ban bigint; v_until timestamptz; v_evidence text;
begin
  p := private.target_person(p_username, '{moderator,admin,superadmin}');
  if p_from ~ '^message:[0-9]{1,18}$' then
    select m.body into v_evidence from public.messages m where m.id = split_part(p_from, ':', 2)::bigint and m.user_id = p.id;
  elsif p_from ~ '^review:[0-9]{1,18}$' then
    select r.body into v_evidence from public.reviews r where r.id = split_part(p_from, ':', 2)::bigint and r.user_id = p.id;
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

create function public.ban_person(p_username text, p_reason text, p_days integer) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  p := private.target_person(p_username, '{admin,superadmin}');
  if length(btrim(p_reason)) not between 3 and 500 or p_days not between 1 and 365 then raise exception 'not_found'; end if;
  insert into public.bans (user_id, issued_by, reason, ends_at) values (p.id, auth.uid(), btrim(p_reason), now() + make_interval(days => p_days));
end $$;

-- Undoing one strike also ends the ban that came with it.
create function private.undo(p_type text, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_type = 'strike' then
    update public.strikes set withdrawn_at = now() where id = p_id and withdrawn_at is null;
    update public.bans set lifted_at = now() where id = (select ban_id from public.strikes where id = p_id) and lifted_at is null;
  elsif p_type = 'ban' then
    update public.bans set lifted_at = now() where id = p_id and lifted_at is null;
  elsif p_type = 'review' then
    update public.reviews set status = 'visible', hold_reason = null where id = p_id and status = 'removed';
  end if;
end $$;

create function public.undo_penalty(p_type text, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  if p_type = 'strike' then select user_id into v_user from public.strikes where id = p_id;
  elsif p_type = 'ban' then select user_id into v_user from public.bans where id = p_id; end if;
  if v_user is null then raise exception 'not_found'; end if;
  if v_user = auth.uid() then raise exception 'staff_target'; end if;
  perform private.undo(p_type, p_id);
end $$;

create function public.set_role(p_username text, p_role public.app_role) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  p := private.target_person(p_username, '{superadmin}');
  if p_role = 'superadmin' then raise exception 'blocked'; end if;
  if p_role <> 'member' and private.is_blocked(p.id) then raise exception 'banned_target'; end if;
  update public.profiles set role = p_role where id = p.id;
end $$;

-- What a person can see about themselves -------------------------------

create function public.my_notices() returns table (unread bigint, banned boolean, banned_until timestamptz)
language sql stable security definer set search_path = '' as $$
  with b as (select ends_at from public.bans where user_id = (select auth.uid()) and lifted_at is null
    and starts_at <= now() and (ends_at is null or ends_at > now()))
  select (select count(*) from public.strikes where user_id = (select auth.uid()) and seen_at is null)
      + (select count(*) from public.appeals where user_id = (select auth.uid()) and decided_at is not null and seen_at is null),
    exists (select 1 from b),
    case when exists (select 1 from b where ends_at is null) then null else (select max(ends_at) from b) end;
$$;

create function public.my_standing()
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
  ) as x (kind, id, rule, note, evidence, number, ends_at, over, undone, created_at)
  left join public.appeals a on a.target_type = x.kind and a.target_id = x.id
  order by x.created_at desc limit 100;
$$;

create function public.read_notices() returns void
language sql security definer set search_path = '' as $$
  update public.strikes set seen_at = now() where user_id = auth.uid() and seen_at is null;
  update public.appeals set seen_at = now() where user_id = auth.uid() and decided_at is not null and seen_at is null;
$$;

-- Open to banned people: that's the point.
create function public.make_appeal(p_type text, p_id bigint, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.strikes where p_type = 'strike' and id = p_id and user_id = auth.uid() and withdrawn_at is null
    union all select 1 from public.bans b where p_type = 'ban' and b.id = p_id and b.user_id = auth.uid() and b.lifted_at is null
      and not exists (select 1 from public.strikes k where k.ban_id = b.id)
    union all select 1 from public.reviews where p_type = 'review' and id = p_id and user_id = auth.uid() and status = 'removed') then
    raise exception 'not_found';
  end if;
  insert into public.appeals (user_id, target_type, target_id, body) values (auth.uid(), p_type, p_id, btrim(p_body));
exception when unique_violation then raise exception 'already_appealed';
end $$;

-- Dashboard -----------------------------------------------------------

-- Who made the decision being appealed.
create function private.judge(a public.appeals) returns uuid
language sql stable security definer set search_path = '' as $$
  select case a.target_type
    when 'strike' then (select issued_by from public.strikes where id = a.target_id)
    when 'ban' then (select issued_by from public.bans where id = a.target_id)
    else (select l.actor_id from public.audit_log l where l.target_table = 'reviews' and l.target_id = a.target_id::text
      and l.after ->> 'status' = 'removed' and l.before ->> 'status' <> 'removed' order by l.id desc limit 1) end;
$$;

create function public.mod_appeals()
returns table (id bigint, username text, kind text, rule text, note text, evidence text, body text, created_at timestamptz, judge text, can_decide boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  return query
  select a.id, p.username, a.target_type, k.rule, coalesce(k.note, b.reason), coalesce(k.evidence, r.body), a.body, a.created_at, j.username,
    a.user_id <> auth.uid() and (private.has_role('{superadmin}') or j.id is distinct from auth.uid())
  from public.appeals a join public.profiles p on p.id = a.user_id
  left join public.strikes k on a.target_type = 'strike' and k.id = a.target_id
  left join public.bans b on a.target_type = 'ban' and b.id = a.target_id
  left join public.reviews r on a.target_type = 'review' and r.id = a.target_id
  left join public.profiles j on j.id = private.judge(a)
  where a.status = 'open' order by a.id limit 100;
end $$;

create function public.decide_appeal(p_id bigint, p_overturn boolean, p_reply text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.appeals;
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  select * into a from public.appeals where id = p_id and status = 'open' for update;
  if a.id is null then raise exception 'not_found'; end if;
  -- Someone else has to look. The superadmin may be the only one here, so they can.
  if a.user_id = auth.uid() or (private.judge(a) = auth.uid() and not private.has_role('{superadmin}')) then raise exception 'own_decision'; end if;
  if p_overturn then perform private.undo(a.target_type, a.target_id); end if;
  update public.appeals set status = case when p_overturn then 'overturned' else 'upheld' end, reply = nullif(left(btrim(p_reply), 500), ''),
    decided_by = auth.uid(), decided_at = now() where id = p_id;
end $$;

create function private.waiting() returns table (reviews bigint, messages bigint, appeals bigint, oldest timestamptz)
language sql stable security definer set search_path = '' as $$
  with rep as (select target_type, target_id, min(created_at) as at from public.reports where status = 'open' group by 1, 2),
  rv as (select coalesce(rep.at, r.votes_frozen_at, r.edited_at, r.created_at) as at from public.reviews r
    left join rep on rep.target_type = 'review' and rep.target_id = r.id::text
    where r.status <> 'removed' and ((r.status = 'held' and r.deleted_at is null) or rep.at is not null or r.votes_frozen_at is not null)),
  ms as (select coalesce(rep.at, m.created_at) as at from public.messages m
    left join rep on rep.target_type = 'message' and rep.target_id = m.id::text
    where m.status = 'held' or (rep.at is not null and m.status = 'visible')),
  ap as (select created_at as at from public.appeals where status = 'open')
  select (select count(*) from rv), (select count(*) from ms), (select count(*) from ap),
    (select min(at) from (select at from rv union all select at from ms union all select at from ap) x);
$$;

create function public.mod_waiting() returns bigint
language sql stable security definer set search_path = '' as $$
  select case when private.has_role('{moderator,admin,superadmin}') then (select w.reviews + w.messages + w.appeals from private.waiting() w) else 0 end;
$$;

create function public.mod_overview()
returns table (reviews bigint, messages bigint, appeals bigint, oldest timestamptz, members bigint, new_members bigint, active bigint,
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

create function public.find_people(p_query text)
returns table (username text, role public.app_role, created_at timestamptz, strikes integer, banned boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  return query select p.username, p.role, p.created_at, private.live_strikes(p.id), private.is_blocked(p.id)
  from public.profiles p where p.deleted_at is null and strpos(p.username, lower(btrim(coalesce(p_query, '')))) > 0
  order by (p.username = lower(btrim(p_query))) desc, (p.role <> 'member') desc, p.created_at desc limit 40;
end $$;

create function public.person_card(p_username text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  select * into p from public.profiles where username = p_username and deleted_at is null;
  if p.id is null then return null; end if;
  return jsonb_build_object('username', p.username, 'role', p.role, 'created_at', p.created_at, 'live_strikes', private.live_strikes(p.id),
    'invite', (select i.note from public.invites i where i.id = p.invite_id),
    'muted_until', (select max(until) from public.mutes where user_id = p.id and until > now()),
    'strikes', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'rule', k.rule, 'note', k.note, 'evidence', k.evidence, 'number', k.number,
      'created_at', k.created_at, 'withdrawn', k.withdrawn_at is not null, 'by', j.username) order by k.id desc), '[]')
      from public.strikes k join public.profiles j on j.id = k.issued_by where k.user_id = p.id),
    'bans', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'reason', b.reason, 'starts_at', b.starts_at, 'ends_at', b.ends_at,
      'active', b.lifted_at is null and (b.ends_at is null or b.ends_at > now()), 'lifted', b.lifted_at is not null, 'by', j.username,
      'from_strike', exists (select 1 from public.strikes k where k.ban_id = b.id)) order by b.id desc), '[]')
      from public.bans b left join public.profiles j on j.id = b.issued_by where b.user_id = p.id),
    'messages', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select m.id, m.room_id, m.body, m.status, m.created_at from public.messages m where m.user_id = p.id order by m.id desc limit 15) x),
    'reviews', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select r.id, t.name as title, r.body, r.status, r.created_at from public.reviews r join public.titles t on t.id = r.title_id where r.user_id = p.id order by r.id desc limit 15) x));
end $$;

create function public.mod_log(p_before bigint)
returns table (id bigint, at timestamptz, actor text, action text, target_table text, person text, before jsonb, after jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  -- Only what staff did: people editing their own things isn't moderation.
  return query select l.id, l.at, j.username, l.action, l.target_table, p.username,
    l.before - '{user_id,body,evidence,code}'::text[], l.after - '{user_id,body,evidence,code}'::text[]
  from public.audit_log l join public.profiles j on j.id = l.actor_id
  left join public.profiles p on p.id::text = coalesce(l.after ->> 'user_id', l.before ->> 'user_id', case when l.target_table = 'profiles' then l.target_id end)
  where (p_before is null or l.id < p_before) and l.target_table <> 'reports'
    and not (l.target_table in ('strikes', 'appeals') and l.before ->> 'seen_at' is distinct from l.after ->> 'seen_at')
  order by l.id desc limit 50;
end $$;

-- Big releases --------------------------------------------------------

create function public.feature_title(p_type public.media_type, p_tmdb_id integer, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title bigint;
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  select id into v_title from public.titles where media_type = p_type and tmdb_id = p_tmdb_id;
  if v_title is null then raise exception 'not_found'; end if;
  if not p_on then delete from public.featured_titles where title_id = v_title; return; end if;
  perform pg_advisory_xact_lock(hashtextextended('featured', 0));
  if (select count(*) from public.featured_titles where title_id <> v_title) >= 2 then raise exception 'two_featured'; end if;
  insert into public.featured_titles (title_id) values (v_title) on conflict do nothing;
end $$;

create function public.featured()
returns table (media_type public.media_type, tmdb_id integer, title text, poster_path text, room_id bigint, state public.room_status, asks bigint, needed integer)
language sql stable security definer set search_path = '' as $$
  select t.media_type, t.tmdb_id, t.name, t.poster_path, r.id, private.room_state(r),
    (select count(*) from public.room_asks a where a.room_id = r.id), case when s.rooms_enabled then s.asks_to_open end
  from public.featured_titles f join public.titles t on t.id = f.title_id cross join public.moderation_settings s
  left join public.rooms r on r.title_id = t.id and r.media_type = 'movie'
  order by f.id;
$$;

-- Remember when staff opened a room themselves: the beta is about rooms that fill without that.
create or replace function public.open_room(p_type public.media_type, p_tmdb_id integer, p_season integer, p_episode integer) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  if not private.has_role('{superadmin}') then raise exception 'blocked'; end if;
  r := private.find_or_make_room(p_type, p_tmdb_id, p_season, p_episode);
  if r.status = 'closed' then raise exception 'room_closed'; end if; -- reopen it from the moderator page
  if r.opened_at is null then update public.rooms set opened_by = auth.uid() where id = r.id; end if;
  perform private.open_now(r.id);
  return r.id;
end $$;

-- Access --------------------------------------------------------------

alter table public.strikes enable row level security;
alter table public.appeals enable row level security;
alter table public.invites enable row level security;
alter table public.featured_titles enable row level security;
revoke all on public.strikes, public.appeals, public.invites, public.featured_titles from anon, authenticated, service_role;
grant select on public.strikes, public.appeals, public.invites, public.featured_titles to service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
    and p.proname in ('invite_required','invite_works','create_invite','revoke_invite','list_invites','set_invite_only','give_strike','ban_person',
      'undo_penalty','set_role','my_notices','my_standing','read_notices','make_appeal','mod_appeals','decide_appeal','mod_waiting','mod_overview',
      'find_people','person_card','mod_log','feature_title','featured')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
    if f::text ~ '^(public\.)?invite_works' then execute format('grant execute on function %s to service_role', f);
    elsif f::text ~ '^(public\.)?(invite_required|featured)\(' then execute format('grant execute on function %s to anon, authenticated', f);
    else execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
