-- "Someone is typing". Never says who.

alter table private.room_presence add column typed_at timestamptz;

-- p_tab is a random word each open page makes up, so a page can tell its own from other people's, and two people from one.
create function public.typing(p_room bigint, p_tab text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tab !~ '^[a-z0-9]{8,12}$' then raise exception 'not_found'; end if;
  perform private.may_talk(auth.uid(), p_room);
  -- At most once every 3 seconds each, and only from somebody who's in the room.
  update private.room_presence set typed_at = now() where room_id = p_room and user_id = auth.uid() and coalesce(typed_at < now() - interval '3 seconds', true);
  if found then perform private.tell_room(p_room, 'typing', jsonb_build_object('tab', p_tab)); end if;
end $$;
revoke execute on function public.typing(bigint, text) from public, anon, authenticated, service_role;
grant execute on function public.typing(bigint, text) to authenticated;
