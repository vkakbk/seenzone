-- When a room goes quiet or is locked, its best-liked messages stay on the title's page.

alter table public.messages add column off_highlights boolean not null default false; -- the author took it off

-- Up to three a room: at least two people other than the author reacted. Only for people who may read the room.
create function public.room_highlights(p_type public.media_type, p_tmdb_id integer, p_season integer)
returns table (id bigint, room_id bigint, episode_number integer, username text, body text, created_at timestamptz, reactions jsonb, mine boolean, seen boolean)
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  done as materialized (select r.* from public.rooms r join public.titles t on t.id = r.title_id
    where t.media_type = p_type and t.tmdb_id = p_tmdb_id and r.season_number is not distinct from p_season and private.room_state(r) in ('quiet', 'locked')),
  liked as (
    select m.*, c.n, row_number() over (partition by m.room_id order by c.n desc, m.id desc) as place
    from done d join public.messages m on m.room_id = d.id cross join me
    cross join lateral (select count(distinct x.user_id) as n from public.message_reactions x where x.message_id = m.id and x.user_id <> m.user_id) c
    where m.status = 'visible' and m.poll is null and m.reply_to is null and not m.off_highlights and c.n >= 2
      and not exists (select 1 from public.user_blocks b where b.user_id = me.id and b.blocked_id = m.user_id))
  select l.id, l.room_id, d.episode_number, p.username, l.body, l.created_at, private.reaction_counts(l.id), l.user_id = me.id, private.has_seen_room(me.id, d)
  from liked l join done d on d.id = l.room_id join public.profiles p on p.id = l.user_id cross join me
  where me.id is not null and l.place <= 3 and p.deleted_at is null and not private.is_blocked(me.id)
  order by d.episode_number nulls first, l.place;
$$;
create function public.hide_highlight(p_message bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.messages set off_highlights = true where id = p_message and user_id = auth.uid();
  if not found then raise exception 'not_found'; end if;
end $$;

revoke execute on function public.room_highlights(public.media_type, integer, integer), public.hide_highlight(bigint) from public, anon, authenticated, service_role;
grant execute on function public.room_highlights(public.media_type, integer, integer), public.hide_highlight(bigint) to authenticated;
