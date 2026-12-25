-- Act 2: one review per person, votes, reports, limits and a moderator queue.
-- Rules live here, not in the site, so every path to the data obeys them.

create type public.review_status as enum ('visible', 'held', 'removed');

-- One row of dials. Change them without touching code.
create table public.moderation_settings (
  only_row boolean primary key default true check (only_row),
  new_account_hours integer not null default 24,   -- votes don't count, limits are lower
  young_account_days integer not null default 7,   -- used when judging a vote spike
  spike_minutes integer not null default 10,
  spike_votes integer not null default 10,         -- this many one way, half from young accounts
  spike_downvotes integer not null default 25      -- or this many downvotes from anyone
);
insert into public.moderation_settings default values;

create table public.reviews (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  title_id bigint not null,
  media_type public.media_type not null,
  season_number integer,
  body text not null check (length(btrim(body)) between 10 and 4000),
  spoiler boolean not null default false,
  spoiler_locked boolean not null default false, -- a moderator marked it; the author can't undo that
  status public.review_status not null default 'visible',
  hold_reason text,
  votes_frozen_at timestamptz,  -- score hidden while a spike is checked
  spike_from timestamptz,
  spike_direction smallint,
  votes_checked_at timestamptz, -- a moderator looked; earlier votes don't trigger again
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  foreign key (title_id, media_type) references public.titles (id, media_type),
  constraint review_shape check (
    (media_type = 'movie' and season_number is null)
    or (media_type = 'tv' and season_number is not null and season_number >= 0)
  ),
  constraint one_review_each unique nulls not distinct (user_id, title_id, season_number)
);
create index reviews_title_idx on public.reviews (title_id, media_type, season_number);
create index reviews_attention_idx on public.reviews (id) where status = 'held' or votes_frozen_at is not null;

create table public.review_votes (
  review_id bigint not null references public.reviews (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  value smallint not null check (value in (-1, 0, 1)), -- 0: taken back
  cast_at timestamptz not null default now(),
  voided_at timestamptz, -- thrown out as part of a brigade, for good
  primary key (review_id, user_id)
);
create index review_votes_user_idx on public.review_votes (user_id);
create index review_votes_recent_idx on public.review_votes (review_id, cast_at);

alter table public.reports add column details text check (length(details) <= 500);
create index reports_target_idx on public.reports (target_type, target_id);

create table private.action_log (
  user_id uuid not null,
  action text not null,
  at timestamptz not null default now()
);
create index action_log_idx on private.action_log (user_id, action, at);

create table private.blocked_email_domains (domain text primary key);

create trigger audit_reviews after update or delete on public.reviews
  for each row execute function private.write_audit();
create trigger audit_settings after update on public.moderation_settings
  for each row execute function private.write_audit();

-- Helpers -------------------------------------------------------------

-- The settings row has no id, so give the audit log something to file it under.
create or replace function private.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return null; end if;
  insert into public.audit_log (actor_id, action, target_table, target_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name,
    coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id', 'settings'), to_jsonb(old), to_jsonb(new));
  return null;
end $$;

create function private.is_new(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.created_at > now() - make_interval(hours => s.new_account_hours)
  from public.profiles p, public.moderation_settings s where p.id = p_user;
$$;

-- Counts an action and refuses it past the limit. New accounts get a third.
create function private.spend(p_user uuid, p_action text, p_max integer, p_window interval) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || p_action, 0));
  delete from private.action_log where user_id = p_user and at < now() - interval '1 day';
  if ((select count(*) from private.action_log where user_id = p_user and action = p_action and at > now() - p_window)
      >= (case when private.is_new(p_user) then greatest(p_max / 3, 1) else p_max end)) then
    raise exception 'too_fast';
  end if;
  insert into private.action_log (user_id, action) values (p_user, p_action);
end $$;

create function private.score(p_review bigint) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(v.value), 0)::integer
  from public.review_votes v join public.profiles p on p.id = v.user_id, public.moderation_settings s
  where v.review_id = p_review and v.voided_at is null and p.deleted_at is null
    and p.created_at <= now() - make_interval(hours => s.new_account_hours);
$$;

create function private.email_blocked(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  with parts as (select string_to_array(lower(split_part(p_email, '@', 2)), '.') as p)
  select exists (
    select 1 from parts, generate_series(1, cardinality(p) - 1) i
    join private.blocked_email_domains b on true
    where b.domain = array_to_string(p[i:], '.'));
$$;

-- Sign-up -------------------------------------------------------------

create or replace function private.create_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_user_meta_data ->> 'adult_confirmed', '') <> 'true' then
    raise exception 'Age confirmation is required';
  end if;
  if private.email_blocked(new.email) then
    raise exception 'Disposable email addresses are not allowed';
  end if;
  insert into public.profiles (id, username, adult_confirmed_at)
  values (new.id, new.raw_user_meta_data ->> 'username', now());
  return new;
end $$;

create function public.email_blocked(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.email_blocked(p_email);
$$;

-- Writing (server only) -----------------------------------------------

create function public.save_review(
  p_user uuid, p_type public.media_type, p_tmdb_id integer, p_season integer,
  p_body text, p_spoiler boolean, p_hold_reason text
) returns public.review_status
language plpgsql security definer set search_path = '' as $$
declare v_title bigint; v_old public.reviews; v_status public.review_status;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select id into v_title from public.titles where media_type = p_type and tmdb_id = p_tmdb_id;
  if not exists (select 1 from public.seen where user_id = p_user and title_id = v_title
      and season_number is not distinct from p_season) then
    raise exception 'not_seen';
  end if;
  perform private.spend(p_user, 'review', 10, interval '1 hour');

  select * into v_old from public.reviews
  where user_id = p_user and title_id = v_title and season_number is not distinct from p_season for update;
  if v_old.status = 'removed' then raise exception 'removed'; end if;

  v_status := case when p_hold_reason is null then 'visible' else 'held' end;
  insert into public.reviews as r (user_id, title_id, media_type, season_number, body, spoiler, status, hold_reason)
  values (p_user, v_title, p_type, p_season, btrim(p_body), p_spoiler, v_status, p_hold_reason)
  on conflict on constraint one_review_each do update
    set body = excluded.body, spoiler = excluded.spoiler or r.spoiler_locked,
        status = excluded.status, hold_reason = excluded.hold_reason, edited_at = now(), deleted_at = null;
  return v_status;
end $$;

create function public.delete_review(p_user uuid, p_review bigint) returns void
language sql security definer set search_path = '' as $$
  update public.reviews set deleted_at = now() where id = p_review and user_id = p_user and deleted_at is null;
$$;

create function public.cast_vote(p_user uuid, p_review bigint, p_value integer)
returns table (score integer, frozen boolean, counts boolean)
language plpgsql security definer set search_path = '' as $$
declare r public.reviews; s public.moderation_settings; v_from timestamptz; v_total integer; v_young integer;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  -- Votes on one review queue up here, so a burst can't slip past the count.
  select * into r from public.reviews where id = p_review and status = 'visible' and deleted_at is null for update;
  if r.id is null then raise exception 'not_found'; end if;
  if r.user_id = p_user then raise exception 'own_review'; end if;
  perform private.spend(p_user, 'vote', 60, interval '10 minutes');

  -- voided_at is left alone: a vote thrown out stays out.
  insert into public.review_votes (review_id, user_id, value) values (p_review, p_user, p_value)
  on conflict (review_id, user_id) do update set value = excluded.value, cast_at = now();

  select * into s from public.moderation_settings;
  if r.votes_frozen_at is null and p_value <> 0 then
    v_from := greatest(now() - make_interval(mins => s.spike_minutes), coalesce(r.votes_checked_at, '-infinity'));
    select count(*), count(*) filter (where p.created_at > now() - make_interval(days => s.young_account_days))
      into v_total, v_young
    from public.review_votes v join public.profiles p on p.id = v.user_id
    where v.review_id = p_review and v.value = p_value and v.cast_at > v_from and v.voided_at is null;
    if (v_total >= s.spike_votes and v_young * 2 >= v_total)
       or (p_value = -1 and v_total >= s.spike_downvotes) then
      update public.reviews set votes_frozen_at = now(), spike_from = v_from, spike_direction = p_value
      where id = p_review returning * into r;
    end if;
  end if;

  return query select case when r.votes_frozen_at is null then private.score(p_review) end,
    r.votes_frozen_at is not null, not private.is_new(p_user);
end $$;

create function public.report_review(p_user uuid, p_review bigint, p_reason text, p_details text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  if p_reason not in ('spoiler', 'abuse', 'spam', 'other') then raise exception 'not_found'; end if;
  if not exists (select 1 from public.reviews where id = p_review and status = 'visible' and deleted_at is null) then
    raise exception 'not_found';
  end if;
  if exists (select 1 from public.reviews where id = p_review and user_id = p_user) then raise exception 'own_review'; end if;
  perform private.spend(p_user, 'report', 15, interval '1 hour');
  insert into public.reports (reporter_id, target_type, target_id, reason, details)
  values (p_user, 'review', p_review::text, p_reason, nullif(btrim(p_details), ''))
  on conflict (reporter_id, target_type, target_id) do nothing;
end $$;

-- Reading -------------------------------------------------------------

create function public.list_reviews(
  p_type public.media_type, p_tmdb_id integer, p_season integer, p_sort text, p_limit integer, p_offset integer
) returns table (id bigint, username text, body text, spoiler boolean, created_at timestamptz, edited boolean,
  score integer, frozen boolean, my_vote integer, mine boolean, total bigint)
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
    count(*) over ()
  from found f left join public.review_votes v on v.review_id = f.id and v.user_id = (select auth.uid())
  order by case when p_sort = 'new' then null else coalesce(f.score, 0) end desc nulls last, f.created_at desc, f.id desc
  limit least(p_limit, 50) offset p_offset;
$$;

create function public.my_review(p_type public.media_type, p_tmdb_id integer, p_season integer)
returns table (id bigint, body text, spoiler boolean, spoiler_locked boolean, status public.review_status, deleted boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.body, r.spoiler, r.spoiler_locked, r.status, r.deleted_at is not null
  from public.reviews r join public.titles t on t.id = r.title_id
  where r.user_id = (select auth.uid()) and t.media_type = p_type and t.tmdb_id = p_tmdb_id
    and r.season_number is not distinct from p_season;
$$;

-- Moderators ----------------------------------------------------------
-- These run as the signed-in moderator, so the audit log names them.

create function public.mod_queue(p_removed boolean)
returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, season_number integer,
  author text, body text, spoiler boolean, status public.review_status, hold_reason text, deleted boolean,
  reports jsonb, frozen_at timestamptz, spike_direction smallint, spike_votes bigint, spike_young bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'blocked'; end if;
  return query
  select r.id, r.media_type, t.tmdb_id, t.name, r.season_number, p.username, r.body, r.spoiler, r.status,
    r.hold_reason, r.deleted_at is not null, coalesce(rep.list, '[]'::jsonb), r.votes_frozen_at, r.spike_direction,
    coalesce(sp.total, 0), coalesce(sp.young, 0)
  from public.reviews r
  join public.titles t on t.id = r.title_id
  join public.profiles p on p.id = r.user_id
  left join lateral (
    select jsonb_agg(jsonb_build_object('reason', o.reason, 'details', o.details) order by o.id) as list, min(o.created_at) as first
    from public.reports o where o.target_type = 'review' and o.target_id = r.id::text and o.status = 'open'
  ) rep on true
  left join lateral (
    select count(*) as total,
      count(*) filter (where vp.created_at > now() - make_interval(days => s.young_account_days)) as young
    from public.review_votes v join public.profiles vp on vp.id = v.user_id, public.moderation_settings s
    where r.votes_frozen_at is not null and v.review_id = r.id and v.value = r.spike_direction
      and v.cast_at > r.spike_from and v.voided_at is null
  ) sp on true
  where case when p_removed then r.status = 'removed'
    else r.status <> 'removed' and ((r.status = 'held' and r.deleted_at is null) or rep.list is not null or r.votes_frozen_at is not null) end
  order by case when p_removed then -r.id else 0 end,
    least(rep.first, r.votes_frozen_at, case when r.status = 'held' then coalesce(r.edited_at, r.created_at) end)
  limit 100;
end $$;

create function public.mod_decide(p_review bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reviews; v_outcome public.report_status;
begin
  if not private.is_staff() or private.is_blocked(auth.uid()) then raise exception 'blocked'; end if;
  select * into r from public.reviews where id = p_review for update;
  if r.id is null then raise exception 'not_found'; end if;
  -- Nobody judges their own review, except the superadmin, who may be the only one here.
  if r.user_id = auth.uid() and not exists (select 1 from public.profiles where id = auth.uid() and role = 'superadmin') then
    raise exception 'own_review';
  end if;

  if p_action = 'approve' then
    update public.reviews set status = 'visible', hold_reason = null where id = p_review;
    v_outcome := 'dismissed';
  elsif p_action = 'remove' then
    update public.reviews set status = 'removed' where id = p_review;
    v_outcome := 'actioned';
  elsif p_action = 'spoiler' then
    update public.reviews set spoiler = true, spoiler_locked = true, status = 'visible', hold_reason = null where id = p_review;
    v_outcome := 'actioned';
  elsif p_action in ('keep_votes', 'void_votes') then
    if r.votes_frozen_at is null then raise exception 'not_found'; end if;
    if p_action = 'void_votes' then
      update public.review_votes set voided_at = now()
      where review_id = p_review and value = r.spike_direction and cast_at > r.spike_from and voided_at is null;
    end if;
    update public.reviews set votes_frozen_at = null, spike_from = null, spike_direction = null, votes_checked_at = now()
    where id = p_review;
  else
    raise exception 'not_found';
  end if;

  if v_outcome is not null then
    update public.reports set status = v_outcome, handled_by = auth.uid(), handled_at = now()
    where target_type = 'review' and target_id = p_review::text and status = 'open';
  end if;
end $$;

-- Access --------------------------------------------------------------

alter table public.moderation_settings enable row level security;
alter table public.reviews enable row level security;
alter table public.review_votes enable row level security;
revoke all on public.moderation_settings, public.reviews, public.review_votes from anon, authenticated, service_role;
revoke all on private.action_log, private.blocked_email_domains from anon, authenticated, service_role;
grant select, update on public.moderation_settings to service_role;
grant select on public.reviews, public.review_votes to service_role;
grant select on public.moderation_settings to authenticated;
create policy "staff read settings" on public.moderation_settings for select to authenticated
  using ((select private.is_staff()));

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff() to authenticated;
revoke execute on function
  public.email_blocked(text),
  public.save_review(uuid, public.media_type, integer, integer, text, boolean, text),
  public.delete_review(uuid, bigint), public.cast_vote(uuid, bigint, integer),
  public.report_review(uuid, bigint, text, text),
  public.list_reviews(public.media_type, integer, integer, text, integer, integer),
  public.my_review(public.media_type, integer, integer),
  public.mod_queue(boolean), public.mod_decide(bigint, text)
from public, anon, authenticated;
grant execute on function
  public.email_blocked(text),
  public.save_review(uuid, public.media_type, integer, integer, text, boolean, text),
  public.delete_review(uuid, bigint), public.cast_vote(uuid, bigint, integer),
  public.report_review(uuid, bigint, text, text)
to service_role;
grant execute on function public.list_reviews(public.media_type, integer, integer, text, integer, integer) to anon, authenticated;
grant execute on function public.my_review(public.media_type, integer, integer),
  public.mod_queue(boolean), public.mod_decide(bigint, text) to authenticated;
