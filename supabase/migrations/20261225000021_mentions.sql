-- @name in a room. Only rings for people who've already talked there, so it can't be used to pester strangers.

alter table private.notices drop constraint notices_kind_check;
alter table private.notices add constraint notices_kind_check check (kind in ('reply', 'mention', 'review_removed', 'review_ok', 'follow', 'list_removed', 'list_ok', 'match_ask', 'match_yes', 'night_new', 'night_off'));

create function private.notice_mentions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.notices (user_id, kind, message_id)
  select p.id, 'mention', new.id
  from (select distinct lower(x[1]) as name from regexp_matches(new.body, '(?<![[:alnum:]_@.])@([[:alnum:]_]{3,20})(?![[:alnum:]_])', 'g') x limit 5) said
  join public.profiles p on p.username = said.name
  where p.id <> new.user_id and p.deleted_at is null and not private.apart(p.id, new.user_id)
    and exists (select 1 from public.messages m where m.room_id = new.room_id and m.user_id = p.id and m.status = 'visible')
    -- A reply already rings.
    and p.id is distinct from (select o.user_id from public.messages o where o.id = new.reply_to)
  on conflict do nothing;
  return null;
end $$;
create trigger notice_mentions after insert or update of status on public.messages
  for each row when (new.status = 'visible' and new.body like '%@%') execute function private.notice_mentions();

-- Who can be mentioned: whoever talked here last, first.
create function public.room_names(p_room bigint) returns setof text
language sql stable security definer set search_path = '' as $$
  select p.username from (select m.user_id, max(m.id) as last from public.messages m where m.room_id = p_room and m.status = 'visible' group by 1 order by 2 desc limit 300) x
  join public.profiles p on p.id = x.user_id
  where (select private.can_read_room(auth.uid(), p_room)) and p.id <> (select auth.uid()) and p.deleted_at is null and not private.apart(p.id, (select auth.uid()))
  order by x.last desc;
$$;

do $$
declare d text := pg_get_functiondef('private.bell(uuid)'::regprocedure);
begin
  d := replace(d, 'select ''reply'', n.at', 'select n.kind, n.at');
  d := replace(d, 'n.kind = ''reply'' and m.status', 'n.kind in (''reply'', ''mention'') and m.status');
  d := replace(d, 'n2.kind = ''reply''', 'n2.kind in (''reply'', ''mention'')');
  if (select count(*) from regexp_matches(d, '''mention''', 'g')) <> 2 then raise exception 'bell not changed'; end if;
  execute d;
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.room_names(bigint) from public, anon, authenticated, service_role;
grant execute on function public.room_names(bigint) to authenticated;
