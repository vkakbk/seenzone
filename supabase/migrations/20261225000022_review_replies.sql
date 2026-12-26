-- Short replies under a review.

create table public.review_replies (
  id bigint generated always as identity primary key,
  review_id bigint not null references public.reviews (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 500),
  spoiler boolean not null default false,
  status public.review_status not null default 'visible',
  hold_reason text,
  created_at timestamptz not null default now()
);
create index review_replies_review_idx on public.review_replies (review_id, id);
create index review_replies_user_idx on public.review_replies (user_id);
create index review_replies_held_idx on public.review_replies (id) where status = 'held';
create trigger audit_review_replies after update or delete on public.review_replies for each row execute function private.write_audit();
alter table public.reports drop constraint reports_target_type_check;
alter table public.reports add constraint reports_target_type_check check (target_type in ('profile', 'review', 'message', 'list', 'reply'));

alter table private.notices add column reply_id bigint references public.review_replies (id) on delete cascade;
create index notices_reply_idx on private.notices (reply_id);
alter table private.notices drop constraint one_notice_each;
alter table private.notices add constraint one_notice_each unique nulls not distinct (user_id, kind, message_id, review_id, list_id, actor_id, night_id, reply_id);
alter table private.notices drop constraint notices_kind_check;
alter table private.notices add constraint notices_kind_check check (kind in ('reply', 'mention', 'review_reply', 'review_removed', 'review_ok', 'follow', 'list_removed', 'list_ok', 'match_ask', 'match_yes', 'night_new', 'night_off'));

create function public.reply_to_review(p_user uuid, p_review bigint, p_body text, p_spoiler boolean, p_hold_reason text) returns table (id bigint, held boolean)
language plpgsql security definer set search_path = '' as $$
declare r public.reviews; v public.review_replies;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select * into r from public.reviews x where x.id = p_review and x.status = 'visible' and x.deleted_at is null for share;
  if r.id is null then raise exception 'not_found'; end if;
  if private.apart(p_user, r.user_id) then raise exception 'cant_reply'; end if;
  if p_hold_reason = 'Link' and private.is_new(p_user) then raise exception 'no_links_yet'; end if;
  perform private.spend(p_user, 'review_reply', 20, interval '1 hour');
  insert into public.review_replies (review_id, user_id, body, spoiler, status, hold_reason)
  values (p_review, p_user, btrim(p_body), p_spoiler, case when p_hold_reason is null then 'visible' else 'held' end::public.review_status, p_hold_reason) returning * into v;
  return query select v.id, v.status = 'held';
end $$;
create function public.delete_review_reply(p_reply bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.review_replies where id = p_reply and user_id = auth.uid() and status <> 'removed';
  if not found then raise exception 'not_found'; end if;
  update public.reports set status = 'dismissed', handled_at = now() where target_type = 'reply' and target_id = p_reply::text and status = 'open';
end $$;
create function public.list_replies(p_review bigint) returns table (id bigint, username text, colour smallint, picture text, staff boolean, body text, spoiler boolean, held boolean, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.id, p.username, p.colour, (select poster_path from public.titles where id = p.picture_title), p.role <> 'member', x.body, x.spoiler, x.status = 'held', x.user_id is not distinct from (select auth.uid()), x.created_at
  from public.review_replies x join public.reviews r on r.id = x.review_id join public.profiles p on p.id = x.user_id
  where x.review_id = p_review and r.status = 'visible' and r.deleted_at is null and p.deleted_at is null
    and (x.status = 'visible' or (x.status = 'held' and x.user_id = (select auth.uid())))
    and not exists (select 1 from public.user_blocks b where b.user_id = (select auth.uid()) and b.blocked_id = x.user_id)
  order by x.id limit 200;
$$;

-- Counts beside each review, and one review on a page of its own.
do $$
declare d text := pg_get_functiondef('public.list_reviews(public.media_type, integer, integer, text, integer, integer)'::regprocedure);
begin
  drop function public.list_reviews(public.media_type, integer, integer, text, integer, integer);
  d := replace(d, 'total bigint)', 'total bigint, replies bigint)');
  d := replace(d, 'r.season_number), f.total', 'r.season_number), f.total, (select count(*) from public.review_replies y where y.review_id = r.id and y.status = ''visible'')');
  if (select count(*) from regexp_matches(d, 'replies', 'g')) <> 2 then raise exception 'list_reviews not changed'; end if;
  execute d;
end $$;
create function public.one_review(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'type', t.media_type, 'tmdb_id', t.tmdb_id, 'title', t.name, 'poster', t.poster_path, 'season', r.season_number,
    'username', p.username, 'colour', p.colour, 'picture', (select poster_path from public.titles where id = p.picture_title), 'body', r.body, 'spoiler', r.spoiler,
    'created_at', r.created_at, 'edited', r.edited_at is not null, 'score', case when r.votes_frozen_at is null then private.score(r.id) end, 'frozen', r.votes_frozen_at is not null,
    'my_vote', coalesce((select v.value from public.review_votes v where v.review_id = r.id and v.user_id = (select auth.uid())), 0), 'mine', r.user_id is not distinct from (select auth.uid()),
    'rating', (select g.value from public.ratings g where g.user_id = r.user_id and g.title_id = r.title_id and g.season_number is not distinct from r.season_number), 'total', 1,
    'replies', (select count(*) from public.review_replies y where y.review_id = r.id and y.status = 'visible'))
  from public.reviews r join public.titles t on t.id = r.title_id join public.profiles p on p.id = r.user_id
  where r.id = p_id and r.status = 'visible' and r.deleted_at is null and p.deleted_at is null;
$$;

-- Moderation -----------------------------------------------------------

create function public.report_reply(p_user uuid, p_reply bigint, p_reason text, p_details text) returns void
language plpgsql security definer set search_path = '' as $$
declare x public.review_replies;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select * into x from public.review_replies where id = p_reply and status = 'visible';
  if x.id is null or p_reason not in ('spoiler', 'abuse', 'spam', 'other') then raise exception 'not_found'; end if;
  if x.user_id = p_user then raise exception 'own_reply'; end if;
  perform private.spend(p_user, 'report', 15, interval '1 hour');
  insert into public.reports (reporter_id, target_type, target_id, reason, details) values (p_user, 'reply', p_reply::text, p_reason, nullif(btrim(p_details), ''))
  on conflict (reporter_id, target_type, target_id) do nothing;
end $$;
create function private.replies_waiting() returns table (id bigint, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.id, coalesce(o.at, x.created_at) from public.review_replies x
  left join lateral (select min(created_at) as at from public.reports where target_type = 'reply' and target_id = x.id::text and status = 'open') o on true
  where x.id in (select h.id from public.review_replies h where h.status = 'held' union all select q.target_id::bigint from public.reports q where q.target_type = 'reply' and q.status = 'open')
    and x.status <> 'removed';
$$;
create function public.mod_replies() returns table (id bigint, review_id bigint, title text, season_number integer, author text, body text, spoiler boolean, status public.review_status, hold_reason text, reports jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  return query select x.id, x.review_id, t.name, r.season_number, p.username, x.body, x.spoiler, x.status, x.hold_reason,
    (select coalesce(jsonb_agg(jsonb_build_object('reason', o.reason, 'details', o.details) order by o.id), '[]') from public.reports o where o.target_type = 'reply' and o.target_id = x.id::text and o.status = 'open'), x.created_at
  from private.replies_waiting() w join public.review_replies x on x.id = w.id join public.reviews r on r.id = x.review_id join public.titles t on t.id = r.title_id join public.profiles p on p.id = x.user_id
  order by w.at limit 100;
end $$;
create function public.mod_reply(p_reply bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare x public.review_replies;
begin
  if not private.has_role('{moderator,admin,superadmin}') then raise exception 'blocked'; end if;
  select * into x from public.review_replies where id = p_reply for update;
  if x.id is null or p_action not in ('approve', 'remove', 'spoiler') then raise exception 'not_found'; end if;
  if x.user_id = auth.uid() and p_action <> 'remove' and not private.has_role('{superadmin}') then raise exception 'own_reply'; end if;
  update public.review_replies set status = case p_action when 'remove' then 'removed' else 'visible' end::public.review_status, spoiler = spoiler or p_action = 'spoiler',
    hold_reason = case when p_action = 'remove' then hold_reason end where id = p_reply;
  update public.reports set status = case p_action when 'approve' then 'dismissed' else 'actioned' end::public.report_status, handled_by = auth.uid(), handled_at = now()
  where target_type = 'reply' and target_id = p_reply::text and status = 'open';
end $$;

-- The older functions that need to know about replies. Each is changed in place, and it's an error if the words to change aren't there.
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
select pg_temp.edit('private.waiting()', true, 'appeals bigint, oldest', 'appeals bigint, replies bigint, oldest',
  'ap as (select', 'rp as (select at from private.replies_waiting()),' || E'\n  ap as (select', '(select count(*) from ap),', '(select count(*) from ap), (select count(*) from rp),', 'union all select at from ap)', 'union all select at from ap union all select at from rp)');
select pg_temp.edit('public.mod_overview()', true, 'appeals bigint, oldest', 'appeals bigint, replies bigint, oldest');
select pg_temp.edit('public.mod_waiting()', false, 'w.lists + w.appeals', 'w.lists + w.appeals + w.replies');
select pg_temp.edit('public.give_strike(text, text, text, text)', false, '  end if;' || E'\n' || '  v_number', '  elsif p_from ~ ''^reply:[0-9]{1,18}$'' then' || E'\n' ||
  '    select x.body into v_evidence from public.review_replies x where x.id = split_part(p_from, '':'', 2)::bigint and x.user_id = p.id;' || E'\n  end if;\n  v_number');
-- People changing their own things isn't moderation.
select pg_temp.edit('public.mod_log(bigint)', false, 'and l.target_table <> ''reports''', 'and l.target_table <> ''reports'' and not (l.target_table = ''messages'' and l.before ->> ''status'' = l.after ->> ''status'')
    and not (l.target_table = ''nights'' and l.before ->> ''planned_by'' = l.actor_id::text) and not (l.target_table = ''review_replies'' and l.action = ''delete'')');

-- The bell ---------------------------------------------------------------

create function private.notice_review_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.notices (user_id, kind, reply_id)
  select r.user_id, 'review_reply', new.id from public.reviews r where r.id = new.review_id and r.user_id <> new.user_id and not private.apart(r.user_id, new.user_id) on conflict do nothing;
  return null;
end $$;
create trigger notice_review_reply after insert or update of status on public.review_replies
  for each row when (new.status = 'visible') execute function private.notice_review_reply();
-- room_id carries the review's number here, for the link.
create function private.bell_replies(p_user uuid) returns table (kind text, at timestamptz, unread boolean, who text, title text, season integer, episode integer, room_id bigint, words text)
language sql stable security definer set search_path = '' as $$
  select 'review_reply', n.at, n.seen_at is null, p.username, t.name, r.season_number, null::integer, r.id, case when x.spoiler or r.spoiler then null else left(x.body, 140) end
  from private.notices n join public.review_replies x on x.id = n.reply_id join public.reviews r on r.id = x.review_id join public.titles t on t.id = r.title_id join public.profiles p on p.id = x.user_id
  where n.user_id = p_user and n.at > now() - interval '60 days' and x.status = 'visible' and r.status = 'visible' and r.deleted_at is null and not private.apart(p_user, x.user_id);
$$;
select pg_temp.edit('private.bell(uuid)', false, '  select * from private.bell_nights(p_user)', '  select * from private.bell_nights(p_user)' || E'\n  union all\n  select * from private.bell_replies(p_user)');

-- Leaving, and your copy ---------------------------------------------------

create function private.erase_replies() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.reports set status = 'dismissed', handled_at = now() where status = 'open' and target_type = 'reply' and target_id in (select id::text from public.review_replies where user_id = new.id);
  delete from public.review_replies where user_id = new.id;
  return null;
end $$;
create trigger erase_replies after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_replies();
create function private.replies_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('replies_to_reviews', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('review_of', t.name, 'season', r.season_number, 'text', x.body, 'spoiler', x.spoiler, 'status', x.status, 'at', x.created_at)) order by x.id), '[]')
    from public.review_replies x join public.reviews r on r.id = x.review_id join public.titles t on t.id = r.title_id where x.user_id = auth.uid()));
$$;
select pg_temp.edit('public.my_data()', false, 'private.nights_data()', 'private.nights_data() || private.replies_data()');

alter table public.review_replies enable row level security;
revoke all on public.review_replies from anon, authenticated, service_role;
grant select on public.review_replies to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('reply_to_review', 'delete_review_reply', 'list_replies', 'list_reviews', 'one_review', 'report_reply', 'mod_replies', 'mod_reply', 'mod_overview')
  loop execute format('revoke execute on function %s from public, anon, authenticated, service_role', f); end loop;
end $$;
grant execute on function public.reply_to_review(uuid, bigint, text, boolean, text), public.report_reply(uuid, bigint, text, text) to service_role;
grant execute on function public.list_replies(bigint), public.one_review(bigint), public.list_reviews(public.media_type, integer, integer, text, integer, integer) to anon, authenticated;
grant execute on function public.delete_review_reply(bigint), public.mod_replies(), public.mod_reply(bigint, text), public.mod_overview() to authenticated;
