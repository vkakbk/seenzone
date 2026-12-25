-- What a trial with 5,000 pretend people turned up (npm run crowd). The answers are the same, found faster.

create index reviews_removed_idx on public.reviews (id desc) where status = 'removed';

-- Works out each room once, not once for every reply in it.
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

-- Sorts first, then looks up names, pictures and ratings only for the ten on the page. The sum has to agree with private.score.
create or replace function public.list_reviews(p_type public.media_type, p_tmdb_id integer, p_season integer, p_sort text, p_limit integer, p_offset integer)
returns table (id bigint, username text, colour smallint, picture text, body text, spoiler boolean, created_at timestamptz, edited boolean,
  score integer, frozen boolean, my_vote integer, mine boolean, rating integer, total bigint)
language sql stable security definer set search_path = '' as $$
  with found as materialized (
    select r.id, r.created_at, case when r.votes_frozen_at is null then (
        select coalesce(sum(v.value), 0)::integer from public.review_votes v join public.profiles vp on vp.id = v.user_id, public.moderation_settings s
        where v.review_id = r.id and v.voided_at is null and vp.deleted_at is null and vp.created_at <= now() - make_interval(hours => s.new_account_hours)) end as score,
      count(*) over () as total
    from public.reviews r join public.titles t on t.id = r.title_id join public.profiles p on p.id = r.user_id
    where t.media_type = p_type and t.tmdb_id = p_tmdb_id and r.season_number is not distinct from p_season
      and r.status = 'visible' and r.deleted_at is null and p.deleted_at is null
  ), page as materialized (
    select * from found f order by case when p_sort = 'new' then null else coalesce(f.score, 0) end desc nulls last, f.created_at desc, f.id desc
    limit least(p_limit, 50) offset p_offset
  )
  select r.id, p.username, p.colour, (select poster_path from public.titles where id = p.picture_title), r.body, r.spoiler, r.created_at, r.edited_at is not null, f.score,
    r.votes_frozen_at is not null, coalesce((select v.value from public.review_votes v where v.review_id = r.id and v.user_id = (select auth.uid())), 0)::integer, r.user_id is not distinct from (select auth.uid()),
    (select g.value::integer from public.ratings g where g.user_id = r.user_id and g.title_id = r.title_id and g.season_number is not distinct from r.season_number), f.total
  from page f join public.reviews r on r.id = f.id join public.profiles p on p.id = r.user_id
  order by case when p_sort = 'new' then null else coalesce(f.score, 0) end desc nulls last, f.created_at desc, f.id desc;
$$;

-- These start from what's held or reported, instead of reading everything ever posted.
create or replace function private.waiting()
returns TABLE(reviews bigint, messages bigint, lists bigint, appeals bigint, oldest timestamp with time zone)
language sql
stable security definer
set search_path TO ''
AS $$
  with rep as (select target_type, target_id, min(created_at) as at from public.reports where status = 'open' group by 1, 2),
  rv as (select coalesce(rep.at, r.votes_frozen_at, r.edited_at, r.created_at) as at from public.reviews r
    left join rep on rep.target_type = 'review' and rep.target_id = r.id::text
    where r.id in (select h.id from public.reviews h where h.status = 'held' or h.votes_frozen_at is not null union all select o.target_id::bigint from public.reports o where o.target_type = 'review' and o.status = 'open')
      and r.status <> 'removed' and ((r.status = 'held' and r.deleted_at is null) or rep.at is not null or r.votes_frozen_at is not null)),
  ms as (select coalesce(rep.at, m.created_at) as at from public.messages m
    left join rep on rep.target_type = 'message' and rep.target_id = m.id::text
    where m.id in (select h.id from public.messages h where h.status = 'held' union all select o.target_id::bigint from public.reports o where o.target_type = 'message' and o.status = 'open')
      and (m.status = 'held' or (rep.at is not null and m.status = 'visible'))),
  ls as (select at from private.lists_waiting()),
  ap as (select created_at as at from public.appeals where status = 'open')
  select (select count(*) from rv), (select count(*) from ms), (select count(*) from ls), (select count(*) from ap),
    (select min(at) from (select at from rv union all select at from ms union all select at from ls union all select at from ap) x);
$$;

create or replace function public.mod_messages()
returns TABLE(id bigint, room_id bigint, title text, season_number integer, episode_number integer, author text, body text, status review_status, hold_reason text, reasons text[], created_at timestamp with time zone)
language plpgsql
stable security definer
set search_path TO ''
AS $$
begin
  if not private.is_staff() then raise exception 'blocked'; end if;
  return query
  select m.id, m.room_id, t.name, r.season_number, r.episode_number, p.username, m.body, m.status, m.hold_reason,
    coalesce(rep.list, '{}'), m.created_at
  from public.messages m join public.rooms r on r.id = m.room_id join public.titles t on t.id = r.title_id
  join public.profiles p on p.id = m.user_id
  left join lateral (select array_agg(o.reason order by o.id) as list from public.reports o
    where o.target_type = 'message' and o.target_id = m.id::text and o.status = 'open') rep on true
  where m.id in (select h.id from public.messages h where h.status = 'held' union all select o.target_id::bigint from public.reports o where o.target_type = 'message' and o.status = 'open')
    and (m.status = 'held' or (rep.list is not null and m.status = 'visible'))
  order by m.id limit 100;
end $$;

create or replace function public.mod_queue(p_removed boolean)
returns TABLE(id bigint, media_type media_type, tmdb_id integer, title text, season_number integer, author text, body text, spoiler boolean, status review_status, hold_reason text, deleted boolean, reports jsonb, frozen_at timestamp with time zone, spike_direction smallint, spike_votes bigint, spike_young bigint)
language plpgsql
stable security definer
set search_path TO ''
AS $$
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
  where r.id in (select h.id from public.reviews h where p_removed and h.status = 'removed'
      union all select h.id from public.reviews h where not p_removed and (h.status = 'held' or h.votes_frozen_at is not null)
      union all select o.target_id::bigint from public.reports o where o.target_type = 'review' and o.status = 'open' and not p_removed)
    and case when p_removed then r.status = 'removed'
    else r.status <> 'removed' and ((r.status = 'held' and r.deleted_at is null) or rep.list is not null or r.votes_frozen_at is not null) end
  order by case when p_removed then -r.id else 0 end,
    least(rep.first, r.votes_frozen_at, case when r.status = 'held' then coalesce(r.edited_at, r.created_at) end)
  limit 100;
end $$;

-- As one value each, not a row each: the server hands out at most 1,000 rows, and a want list can hold 2,000.
drop function public.my_wants();
create function public.my_wants() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(t.media_type || ':' || t.tmdb_id), '{}') from public.want_list w join public.titles t on t.id = w.title_id where w.user_id = (select auth.uid());
$$;
drop function public.my_skips();
create function public.my_skips() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(t.media_type || ':' || t.tmdb_id), '{}') from public.not_for_me x join public.titles t on t.id = x.title_id where x.user_id = (select auth.uid());
$$;
revoke execute on function public.my_wants(), public.my_skips() from public, anon, authenticated, service_role;
grant execute on function public.my_wants(), public.my_skips() to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
