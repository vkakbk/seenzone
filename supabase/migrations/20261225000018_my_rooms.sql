-- From "seen" to the room: rooms for things you've seen, open ones first, then the ones closest to opening.
create function public.my_rooms() returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, poster_path text, season_number integer, episode_number integer,
  state public.room_status, asks bigint, needed integer, asked boolean, people_today bigint)
language sql stable security definer set search_path = '' as $$
  with mine as materialized (
    select r.* from public.rooms r where r.status in ('gathering', 'open', 'quiet') and exists (select 1 from public.seen s
      where s.user_id = (select auth.uid()) and s.title_id = r.title_id and s.season_number is not distinct from r.season_number and s.episode_number is not distinct from r.episode_number)),
  x as (
    select m.*, w.state, case when w.state = 'quiet' and m.status = 'open' then 0 else (select count(*) from public.room_asks a where a.room_id = m.id) end as asks,
      w.state <> 'open' and not (w.state = 'quiet' and m.status = 'open') and exists (select 1 from public.room_asks a where a.room_id = m.id and a.user_id = (select auth.uid())) as asked,
      case when w.state = 'open' then (select count(distinct g.user_id) from public.messages g where g.room_id = m.id and g.status = 'visible' and g.created_at > now() - interval '1 day') else 0 end as people
    from mine m cross join lateral (select private.room_state(r) as state from public.rooms r where r.id = m.id) w)
  select x.id, x.media_type, t.tmdb_id, t.name, t.poster_path, x.season_number, x.episode_number, x.state, x.asks, s.asks_to_open, x.asked, x.people
  from x join public.titles t on t.id = x.title_id cross join public.moderation_settings s
  where x.state in ('open', 'gathering', 'quiet') and (x.state = 'open' or x.asks > 0) and not x.asked and not private.is_blocked((select auth.uid()))
  order by (x.state = 'open') desc, x.people desc, x.asks desc, x.opened_at desc nulls last, x.id desc limit 24;
$$;
revoke execute on function public.my_rooms() from public, anon, authenticated, service_role;
grant execute on function public.my_rooms() to authenticated;
