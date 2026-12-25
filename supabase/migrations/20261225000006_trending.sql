-- Trending rooms: open rooms ordered by how many people talked in them in the last day.
-- Every room is shared by the whole world, so this ranking is too.

create index messages_recent_idx on public.messages (room_id, created_at) where status = 'visible';

drop function public.open_rooms();
create function public.open_rooms()
returns table (id bigint, media_type public.media_type, tmdb_id integer, title text, poster_path text, season_number integer, episode_number integer,
  last_message timestamptz, people_today bigint, messages_today bigint)
language sql stable security definer set search_path = '' as $$
  select r.id, r.media_type, t.tmdb_id, t.name, t.poster_path, r.season_number, r.episode_number, l.at, d.people, d.messages
  from public.rooms r join public.titles t on t.id = r.title_id
  left join lateral (select m.created_at as at from public.messages m where m.room_id = r.id and m.status = 'visible' order by m.id desc limit 1) l on true
  cross join lateral (select count(distinct m.user_id) as people, count(*) as messages from public.messages m
    where m.room_id = r.id and m.status = 'visible' and m.created_at > now() - interval '1 day') d
  where r.status = 'open' and private.room_state(r) = 'open'
  -- People first, so one person can't talk a room to the top.
  order by d.people desc, d.messages desc, coalesce(l.at, r.opened_at) desc limit 60;
$$;

-- How far along the rooms of these films are.
create function public.film_rooms(p_ids integer[])
returns table (tmdb_id integer, room_id bigint, state public.room_status, asks bigint)
language sql stable security definer set search_path = '' as $$
  select t.tmdb_id, r.id, x.state,
    case when x.state = 'quiet' and r.status = 'open' then 0 else (select count(*) from public.room_asks a where a.room_id = r.id) end
  from public.titles t join public.rooms r on r.title_id = t.id
  cross join lateral (select private.room_state(r) as state) x
  where t.media_type = 'movie' and t.tmdb_id = any (p_ids[1:50]) and x.state <> 'closed';
$$;

revoke execute on function public.open_rooms(), public.film_rooms(integer[]) from public, anon, authenticated, service_role;
grant execute on function public.open_rooms(), public.film_rooms(integer[]) to anon, authenticated;
