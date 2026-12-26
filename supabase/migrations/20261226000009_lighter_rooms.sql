-- Lighter rooms. The online service counts every live update once for each person who gets it, so in a full room the small
-- news (reactions, poll votes, who's here, who's typing, who's watching along) is saved up and sent together.
-- Messages, edits and removals still go out at once.

create or replace function pg_temp.edit(p_fn regprocedure, variadic p_pairs text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  for i in 1 .. cardinality(p_pairs) by 2 loop
    if strpos(d, p_pairs[i]) = 0 then raise exception '% has no: %', p_fn, p_pairs[i]; end if;
    d := replace(d, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute d;
end $$;

create table private.room_news (
  room_id bigint primary key references public.rooms (id) on delete cascade,
  waiting text[] not null default '{}',     -- people, typing, showing, messages
  messages bigint[] not null default '{}',  -- the ones with new reactions or votes
  sent_at timestamptz not null default '-infinity'
);
alter table private.room_news enable row level security;
revoke all on private.room_news from public, anon, authenticated;
alter table private.room_presence add column typed_tab text;

create function private.here_now(p_room bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from private.room_presence x where x.room_id = p_room and x.at > now() - interval '75 seconds';
$$;

-- Sends what's waiting, if it's time. Up to 10 people it always is. After that the gap grows with the room: 2.5 seconds for 50.
-- No timer is needed for what's left over: every open page asks about its room twice a minute, and each time this runs.
create function private.send_news(p_room bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare n private.room_news; v_here bigint; v_news jsonb := '{}'; v_typing jsonb;
begin
  if not exists (select 1 from private.room_news x where x.room_id = p_room and x.waiting <> '{}') then return; end if;
  v_here := private.here_now(p_room);
  select * into n from private.room_news x where x.room_id = p_room for update; -- two at once queue up, and the second finds nothing left
  if n.waiting = '{}' or (v_here > 10 and n.sent_at > clock_timestamp() - make_interval(secs => v_here / 20.0)) then return; end if;
  if 'people' = any (n.waiting) then v_news := v_news || jsonb_build_object('people', v_here); end if;
  if 'showing' = any (n.waiting) then
    v_news := v_news || coalesce((select jsonb_build_object('showing', private.showing_payload(s)) from private.showing_on(p_room) s), '{}');
  end if;
  if 'typing' = any (n.waiting) then
    select jsonb_agg(x.typed_tab) into v_typing from private.room_presence x where x.room_id = p_room and x.typed_at > now() - interval '3 seconds';
    if v_typing is not null then v_news := v_news || jsonb_build_object('typing', v_typing); end if;
  end if;
  if n.messages <> '{}' then
    v_news := v_news || coalesce((select jsonb_build_object('messages', jsonb_agg(jsonb_build_object('id', m.id, 'reactions', private.reaction_counts(m.id), 'votes', private.poll_votes(m))))
      from public.messages m where m.id = any (n.messages) and m.status = 'visible' having count(*) > 0), '{}');
  end if;
  update private.room_news x set waiting = '{}', messages = '{}', sent_at = clock_timestamp() where x.room_id = p_room;
  if v_news <> '{}' then perform private.tell_room(p_room, 'news', v_news); end if;
end $$;

create function private.tell_soon(p_room bigint, p_what text, p_message bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.room_news as n (room_id, waiting, messages) values (p_room, array[p_what], array_remove(array[p_message], null))
  on conflict (room_id) do update set
    waiting = case when p_what = any (n.waiting) then n.waiting else n.waiting || p_what end,
    messages = case when p_message is null or p_message = any (n.messages) then n.messages else n.messages || p_message end;
  perform private.send_news(p_room);
end $$;

-- In a room of more than 20, somebody is always typing, so it says nothing and isn't sent.
create or replace function public.typing(p_room bigint, p_tab text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tab is null or p_tab !~ '^[a-z0-9]{8,12}$' then raise exception 'not_found'; end if;
  perform private.may_talk(auth.uid(), p_room);
  if private.here_now(p_room) > 20 then return; end if;
  -- At most once every 3 seconds each, and only from somebody who's in the room.
  update private.room_presence set typed_at = now(), typed_tab = p_tab where room_id = p_room and user_id = auth.uid() and coalesce(typed_at < now() - interval '3 seconds', true);
  if found then perform private.tell_soon(p_room, 'typing'); end if;
end $$;

-- Once it's sent, they aren't typing it any more, so news that was waiting doesn't say they are.
create function private.stopped_typing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.room_presence set typed_at = null where room_id = new.room_id and user_id = new.user_id and typed_at is not null;
  return null;
end $$;
create trigger message_stops_typing after insert on public.messages for each row execute function private.stopped_typing();

select pg_temp.edit('public.react(uuid, bigint, text, boolean)', $a$perform private.tell_room(m.room_id, 'reaction', jsonb_build_object('id', p_message, 'reactions', v_counts));$a$, $b$perform private.tell_soon(m.room_id, 'messages', p_message);$b$);
select pg_temp.edit('public.vote_in_poll(uuid, bigint, integer)', $a$if found then perform private.tell_room(m.room_id, 'poll', jsonb_build_object('id', p_message, 'votes', v_votes)); end if;$a$, $b$if found then perform private.tell_soon(m.room_id, 'messages', p_message); end if;$b$);
select pg_temp.edit('public.join_showing(bigint, boolean)', $a$if found then perform private.tell_room(s.room_id, 'showing', private.showing_payload(s)); end if;$a$, $b$if found then perform private.tell_soon(s.room_id, 'showing'); end if;$b$);
select pg_temp.edit('public.room_info(bigint)', $a$    if v_new then
      perform private.tell_room(p_room, 'people', jsonb_build_object('n', (select count(*) from private.room_presence x where x.room_id = p_room and x.at > now() - interval '75 seconds')));
    end if;$a$, $b$    if v_new then perform private.tell_soon(p_room, 'people'); else perform private.send_news(p_room); end if;$b$);

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
