-- Fixing or deleting your own room messages.

alter table public.messages
  add column edited_at timestamptz,
  add column first_body text, -- what it said before the first edit, for moderators
  add column taken_back_at timestamptz; -- deleted by its author while a report was open: gone from the room, kept until a moderator has looked

create or replace function private.whole_message(m public.messages) returns text
language sql immutable set search_path = '' as $$
  select m.body || coalesce(E'\n- ' || array_to_string(m.poll, E'\n- '), '') || case when m.first_body <> m.body then E'\n\nBefore it was edited: ' || m.first_body else '' end;
$$;

-- For 15 minutes, and the word filter checks it again.
create function public.edit_message(p_user uuid, p_message bigint, p_body text, p_hold_reason text) returns table (body text, held boolean)
language plpgsql security definer set search_path = '' as $$
declare m public.messages; r public.rooms; v_was public.review_status;
begin
  select * into m from public.messages x where x.id = p_message and x.user_id = p_user and x.status <> 'removed' and x.poll is null for update;
  if m.id is null then raise exception 'not_found'; end if;
  if m.created_at < now() - interval '15 minutes' then raise exception 'edit_over'; end if;
  select * into r from public.rooms x where x.id = m.room_id;
  if private.room_state(r) <> 'open' then raise exception 'room_closed'; end if;
  if not private.can_read_room(p_user, r.id) then raise exception 'blocked'; end if;
  if exists (select 1 from public.mutes u where u.user_id = p_user and u.until > now()) then raise exception 'muted'; end if;
  if p_hold_reason = 'Link' and private.is_new(p_user) then raise exception 'no_links_yet'; end if;
  if btrim(p_body) = m.body then return query select m.body, m.status = 'held'; return; end if;
  perform private.spend(p_user, 'message', 30, interval '1 minute');
  v_was := m.status;
  update public.messages x set body = btrim(p_body), edited_at = now(), first_body = coalesce(x.first_body, x.body),
    status = case when p_hold_reason is null then 'visible' else 'held' end::public.review_status, hold_reason = p_hold_reason
  where x.id = p_message returning * into m;
  if m.status = 'visible' and v_was = 'visible' then perform private.tell_room(m.room_id, 'edit', jsonb_build_object('id', m.id, 'body', m.body));
  elsif m.status = 'visible' then perform private.tell_room(m.room_id, 'message', private.message_payload(m));
  elsif v_was = 'visible' then perform private.tell_room(m.room_id, 'remove', jsonb_build_object('id', m.id, 'held_for', (select p.username from public.profiles p where p.id = p_user))); end if;
  return query select m.body, m.status = 'held';
end $$;

-- Any time. The words go for good, unless somebody has reported them.
create function public.delete_message(p_message bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages x where x.id = p_message and x.user_id = auth.uid() and x.status <> 'removed' for update;
  if m.id is null then raise exception 'not_found'; end if;
  if exists (select 1 from public.reports o where o.target_type = 'message' and o.target_id = m.id::text and o.status = 'open') then
    update public.messages set status = 'removed', taken_back_at = now() where id = m.id;
  else
    perform set_config('seenzone.erasing', 'on', true); -- the log notes that it went, not what it said
    delete from public.messages where id = m.id;
    perform set_config('seenzone.erasing', '', true);
  end if;
  -- Copies of what was sent live, including where others quoted it.
  delete from realtime.messages c where c.topic = 'room:' || m.room_id and ((c.payload ->> 'id' = m.id::text and c.event in ('message', 'edit')) or c.payload ->> 'reply_to' = m.id::text);
  perform private.tell_room(m.room_id, 'remove', jsonb_build_object('id', m.id));
end $$;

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

select pg_temp.edit('private.message_payload(public.messages)', false, '''poll'', m.poll', '''edited'', m.edited_at is not null, ''poll'', m.poll');
select pg_temp.edit('public.list_messages(bigint, bigint)', true, 'my_vote smallint)', 'my_vote smallint, edited boolean)', 'v.user_id = (select auth.uid()))' || E'\n  from public.messages', 'v.user_id = (select auth.uid())), m.edited_at is not null' || E'\n  from public.messages');
select pg_temp.edit('public.mod_messages()', false, 'rep.list is not null and m.status = ''visible''', 'rep.list is not null and (m.status = ''visible'' or m.taken_back_at is not null)');
select pg_temp.edit('private.waiting()', false, 'rep.at is not null and m.status = ''visible''', 'rep.at is not null and (m.status = ''visible'' or m.taken_back_at is not null)');
-- Keeping up a message its author has already deleted means letting it go.
select pg_temp.edit('public.mod_message(bigint, text)', false, '  if p_action = ''approve'' then', '  if p_action = ''approve'' and m.taken_back_at is not null then
    perform set_config(''seenzone.erasing'', ''on'', true);
    delete from public.messages where id = p_message;
    perform set_config(''seenzone.erasing'', '''', true);
  elsif p_action = ''approve'' then');
select pg_temp.edit('private.base_data()', false, '''text'', m.body, ''status'', m.status, ''at'', m.created_at', '''text'', m.body, ''before_you_edited_it'', m.first_body, ''status'', m.status, ''at'', m.created_at, ''edited'', m.edited_at, ''deleted'', m.taken_back_at');

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.edit_message(uuid, bigint, text, text), public.delete_message(bigint), public.list_messages(bigint, bigint) from public, anon, authenticated, service_role;
grant execute on function public.edit_message(uuid, bigint, text, text) to service_role;
grant execute on function public.delete_message(bigint), public.list_messages(bigint, bigint) to authenticated;
