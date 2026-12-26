-- Lists more than one person can add to.

create table public.list_members (
  list_id bigint not null references public.lists (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  invited_at timestamptz not null default now(),
  joined_at timestamptz,
  primary key (list_id, user_id)
);
create index list_members_user_idx on public.list_members (user_id);
alter table public.list_items add column added_by uuid references public.profiles (id) on delete set null;
create index list_items_added_by_idx on public.list_items (added_by);

alter table private.notices drop constraint notices_kind_check;
alter table private.notices add constraint notices_kind_check check (kind in ('reply', 'mention', 'review_reply', 'review_removed', 'review_ok', 'follow', 'list_removed', 'list_ok', 'list_invite', 'list_join', 'match_ask', 'match_yes', 'night_new', 'night_off'));

/* What someone is to a list. Others only have a part in it while it's up. */
create function private.list_role(p_list bigint, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when l.user_id = p_user then 'owner' when l.status = 'visible' then (select case when m.joined_at is null then 'invited' else 'member' end from public.list_members m where m.list_id = l.id and m.user_id = p_user) end
  from public.lists l where l.id = p_list;
$$;
create function private.shared(p_list bigint) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.list_members where list_id = p_list) $$;

create function public.invite_to_list(p_user uuid, p_id bigint, p_username text, p_on boolean, p_hold_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_them uuid;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select * into l from public.lists where id = p_id and user_id = p_user for update;
  select id into v_them from public.profiles where username = p_username and deleted_at is null;
  if l.id is null or v_them is null or v_them = p_user then raise exception 'not_found'; end if;
  if not p_on then
    delete from public.list_members where list_id = p_id and user_id = v_them;
    delete from private.notices where kind = 'list_invite' and list_id = p_id and user_id = v_them and seen_at is null;
    return;
  end if;
  if exists (select 1 from public.list_members where list_id = p_id and user_id = v_them) then return; end if;
  if l.status <> 'visible' then raise exception 'list_waiting'; end if;
  -- A private list's name was never checked, because nobody else could see it.
  if p_hold_reason is not null then raise exception 'list_words'; end if;
  perform private.spend(p_user, 'list_invite', 20, interval '1 hour');
  if (select count(*) from (select 1 from public.follows where (follower_id = p_user and followed_id = v_them) or (follower_id = v_them and followed_id = p_user) order by follower_id for share) x) < 2 then
    raise exception 'not_mutual';
  end if;
  if (select count(*) from public.list_members where list_id = p_id) >= 10 then raise exception 'list_people_full'; end if;
  insert into public.list_members (list_id, user_id) values (p_id, v_them);
  -- Inviting again after a no doesn't ring a second time.
  insert into private.notices (user_id, kind, list_id, actor_id) values (v_them, 'list_invite', p_id, p_user) on conflict do nothing;
end $$;

/* Say yes, say no, or leave later. */
create function public.answer_list_invite(p_user uuid, p_id bigint, p_yes boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  if not p_yes then delete from public.list_members where list_id = p_id and user_id = p_user; return; end if;
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select user_id into v_owner from public.lists where id = p_id and status = 'visible';
  update public.list_members set joined_at = coalesce(joined_at, now()) where list_id = p_id and user_id = p_user and v_owner is not null;
  if not found then raise exception 'not_found'; end if;
  insert into private.notices (user_id, kind, list_id, actor_id) values (v_owner, 'list_join', p_id, p_user) on conflict do nothing;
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

select pg_temp.edit('public.put_on_list(uuid, bigint, public.media_type, integer, boolean)', false,
  'where id = p_id and user_id = p_user for update', 'where id = p_id and private.list_role(id, p_user) in (''owner'', ''member'') for update',
  '(list_id, title_id, place) values (p_id, v_title,', '(list_id, title_id, added_by, place) values (p_id, v_title, p_user,');
select pg_temp.edit('public.move_on_list(uuid, bigint, public.media_type, integer, text)', false,
  'where id = p_id and user_id = p_user for update', 'where id = p_id and private.list_role(id, p_user) in (''owner'', ''member'') for update',
  'and exists (select 1 from public.lists where id = p_id and user_id = p_user)', 'and private.list_role(p_id, p_user) in (''owner'', ''member'')');
select pg_temp.edit('public.save_list(uuid, bigint, text, text, boolean, text)', false, 'when p_public and p_hold_reason', 'when (p_public or private.shared(p_id)) and p_hold_reason');
select pg_temp.edit('private.lists_waiting()', false, 'coalesce(o.at, l.shared_at)', 'coalesce(o.at, l.shared_at, l.created_at)', 'where l.is_public and', 'where (l.is_public or private.shared(l.id) or o.at is not null) and');
select pg_temp.edit('public.mod_list(bigint, boolean)', false, 'id = p_id and is_public for update', 'id = p_id and (is_public or id in (select w.id from private.lists_waiting() w)) for update');
select pg_temp.edit('public.report_list(uuid, bigint, text, text)', false, 'where id = p_id and is_public and status', 'where id = p_id and (is_public or private.list_role(id, p_user) is not null) and status');
select pg_temp.edit('public.lists_for(public.media_type, integer)', false, 'where l.user_id = (select auth.uid()) order',
  'where l.user_id = (select auth.uid()) or (l.status = ''visible'' and l.id in (select list_id from public.list_members where user_id = (select auth.uid()) and joined_at is not null)) order');

create or replace function public.lists_of(p_username text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select id, id = (select auth.uid()) as mine from public.profiles where username = p_username and deleted_at is null)
  select coalesce(jsonb_agg(x.card order by x.asked desc, x.id desc), '[]') from (
    select l.id, false as asked, private.list_card(l) as card from public.lists l join me on me.id = l.user_id where coalesce(me.mine, false) or (l.is_public and l.status = 'visible')
    union all
    select l.id, m.joined_at is null, private.list_card(l) || jsonb_build_object('by', p.username, 'invited', m.joined_at is null)
    from me join public.list_members m on m.user_id = me.id and me.mine join public.lists l on l.id = m.list_id join public.profiles p on p.id = l.user_id where l.status = 'visible') x;
$$;
create or replace function public.get_list(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.list_card(l) || jsonb_build_object('about', l.about, 'owner', p.username, 'colour', p.colour, 'picture', (select poster_path from public.titles where id = p.picture_title),
    'mine', coalesce(p.id = v.me, false), 'role', v.role,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('username', q.username, 'colour', q.colour, 'picture', (select poster_path from public.titles where id = q.picture_title), 'joined', m.joined_at is not null) order by m.joined_at, m.invited_at), '[]')
      from public.list_members m join public.profiles q on q.id = m.user_id where m.list_id = l.id and q.deleted_at is null and (m.joined_at is not null or v.role = 'owner')),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('type', t.media_type, 'id', t.tmdb_id, 'name', t.name, 'poster', t.poster_path, 'year', t.year,
        'by', case when v.role is not null and private.shared(l.id) then a.username end) order by i.place), '[]')
      from public.list_items i join public.titles t on t.id = i.title_id left join public.profiles a on a.id = i.added_by and a.deleted_at is null where i.list_id = l.id))
  from public.lists l join public.profiles p on p.id = l.user_id cross join lateral (select (select auth.uid()) as me, private.list_role(l.id, (select auth.uid())) as role) v
  where l.id = p_id and p.deleted_at is null and (v.role is not null or (l.is_public and l.status = 'visible') or (private.is_staff() and (l.is_public or l.id in (select w.id from private.lists_waiting() w))));
$$;

-- The bell. The notice goes when the invitation does.
select pg_temp.edit('private.bell(uuid)', false,
  'select n.kind, n.at, n.seen_at is null, null, l.name, null, null, null, null
  from private.notices n join public.lists l on l.id = n.list_id where n.user_id = p_user and',
  'select n.kind, n.at, n.seen_at is null, p.username, l.name, null, null, l.id, null
  from private.notices n join public.lists l on l.id = n.list_id left join public.profiles p on p.id = n.actor_id
  where n.user_id = p_user and (n.kind not in (''list_invite'', ''list_join'') or exists (select 1 from public.list_members m where m.list_id = l.id and l.status = ''visible''
    and case n.kind when ''list_invite'' then m.user_id = p_user and m.joined_at is null else m.user_id = n.actor_id end)) and');

create function private.block_ends_lists() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.list_members m using public.lists l where l.id = m.list_id and ((l.user_id = new.user_id and m.user_id = new.blocked_id) or (l.user_id = new.blocked_id and m.user_id = new.user_id));
  return null;
end $$;
create trigger block_ends_lists after insert on public.user_blocks for each row execute function private.block_ends_lists();

create function private.erase_shared_lists() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.list_members where user_id = new.id;
  update public.list_items set added_by = null where added_by = new.id;
  return null;
end $$;
create trigger erase_shared_lists after update on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.erase_shared_lists();
create function private.shared_lists_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lists_you_share', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'by', p.username, 'invited', m.invited_at, 'joined', m.joined_at,
      'you_added', (select coalesce(jsonb_agg(t.name order by i.place), '[]') from public.list_items i join public.titles t on t.id = i.title_id where i.list_id = l.id and i.added_by = m.user_id)) order by m.invited_at), '[]')
    from public.list_members m join public.lists l on l.id = m.list_id and l.status = 'visible' join public.profiles p on p.id = l.user_id where m.user_id = auth.uid()));
$$;
select pg_temp.edit('public.my_data()', false, 'private.replies_data()', 'private.replies_data() || private.shared_lists_data()');

alter table public.list_members enable row level security;
revoke all on public.list_members from anon, authenticated, service_role;
grant select on public.list_members to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.invite_to_list(uuid, bigint, text, boolean, text), public.answer_list_invite(uuid, bigint, boolean) from public, anon, authenticated;
grant execute on function public.invite_to_list(uuid, bigint, text, boolean, text), public.answer_list_invite(uuid, bigint, boolean) to service_role;
