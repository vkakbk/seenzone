-- How alike two people's ratings are. Both have to say yes, and it's separate from picking together: that shows want lists, this shows ratings.

create table public.taste_pairs (
  asker_id uuid not null references public.profiles (id) on delete cascade,
  other_id uuid not null references public.profiles (id) on delete cascade check (asker_id <> other_id),
  asked_at timestamptz not null default now(),
  agreed_at timestamptz,
  primary key (asker_id, other_id)
);
create unique index taste_once_idx on public.taste_pairs (least(asker_id, other_id), greatest(asker_id, other_id));
create index taste_other_idx on public.taste_pairs (other_id);
alter table private.notices drop constraint notices_kind_check;
alter table private.notices add constraint notices_kind_check check (kind in ('reply', 'mention', 'review_reply', 'review_removed', 'review_ok', 'follow', 'list_removed', 'list_ok', 'list_invite', 'list_join', 'match_ask', 'match_yes', 'taste_ask', 'taste_yes', 'night_new', 'night_off'));

create function private.taste_state(p_me uuid, p_them uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when x.agreed_at is not null then 'on' when x.asker_id = p_them then 'asks_me' else 'asked' end
  from public.taste_pairs x where (x.asker_id = p_me and x.other_id = p_them) or (x.asker_id = p_them and x.other_id = p_me);
$$;
/* Everything both have rated. A show counts once for each season. */
create function private.both_rated(p_me uuid, p_them uuid) returns table (title_id bigint, season integer, mine integer, theirs integer)
language sql stable security definer set search_path = '' as $$
  select a.title_id, a.season_number, a.value::integer, b.value::integer
  from public.ratings a join public.ratings b on b.user_id = p_them and b.title_id = a.title_id and b.season_number is not distinct from a.season_number where a.user_id = p_me;
$$;
/* Ratings go from 1 to 10, so 9 apart is as different as it gets. A handful of titles says nothing, so it takes five. */
create function private.alike(p_me uuid, p_them uuid) returns table (rated bigint, apart numeric, percent integer)
language sql stable security definer set search_path = '' as $$
  select count(*), case when count(*) >= 5 then round(avg(abs(mine - theirs)), 1) end, case when count(*) >= 5 then round(100 - avg(abs(mine - theirs)) * 100 / 9)::integer end from private.both_rated(p_me, p_them);
$$;

create function public.ask_taste(p_user uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_them uuid;
begin
  if private.is_blocked(p_user) then raise exception 'blocked'; end if;
  select id into v_them from public.profiles where username = p_username and deleted_at is null;
  if v_them is null or v_them = p_user then raise exception 'not_found'; end if;
  perform private.spend(p_user, 'match', 20, interval '1 hour');
  if (select count(*) from (select 1 from public.follows where (follower_id = p_user and followed_id = v_them) or (follower_id = v_them and followed_id = p_user) order by follower_id for share) x) < 2 then
    raise exception 'not_mutual';
  end if;
  insert into public.taste_pairs (asker_id, other_id) values (p_user, v_them) on conflict do nothing;
  if found then
    insert into private.notices (user_id, kind, actor_id) values (v_them, 'taste_ask', p_user) on conflict do nothing;
    return;
  end if;
  update public.taste_pairs set agreed_at = now() where asker_id = v_them and other_id = p_user and agreed_at is null;
  if found then insert into private.notices (user_id, kind, actor_id) values (v_them, 'taste_yes', p_user) on conflict do nothing; end if;
end $$;

create function public.end_taste(p_username text) returns void
language sql security definer set search_path = '' as $$
  delete from public.taste_pairs x using public.profiles p where p.username = p_username and ((x.asker_id = auth.uid() and x.other_id = p.id) or (x.asker_id = p.id and x.other_id = auth.uid()));
$$;

/* Null unless both have agreed. */
create function public.taste_with(p_username text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with them as (select id from public.profiles where username = p_username and deleted_at is null and private.taste_state((select auth.uid()), id) = 'on'),
  r as materialized (select b.mine, b.theirs, jsonb_build_object('type', t.media_type, 'id', t.tmdb_id, 'name', t.name, 'poster', t.poster_path, 'season', b.season, 'mine', b.mine, 'theirs', b.theirs) as card, t.name
    from them cross join lateral private.both_rated((select auth.uid()), them.id) b join public.titles t on t.id = b.title_id)
  select jsonb_build_object('rated', a.rated, 'apart', a.apart, 'percent', a.percent,
    'love', (select coalesce(jsonb_agg(x.card), '[]') from (select card from r where a.percent is not null and mine >= 7 and theirs >= 7 order by mine + theirs desc, name limit 8) x),
    'differ', (select coalesce(jsonb_agg(x.card), '[]') from (select card from r where a.percent is not null and abs(mine - theirs) >= 2 order by abs(mine - theirs) desc, name limit 8) x))
  from them cross join lateral private.alike((select auth.uid()), them.id) a;
$$;
create function public.my_tastes() returns table (username text, colour smallint, picture text, state text, percent integer)
language sql stable security definer set search_path = '' as $$
  select p.username, p.colour, (select poster_path from public.titles where id = p.picture_title), s.state, case when s.state = 'on' then (select a.percent from private.alike((select auth.uid()), p.id) a) end
  from public.taste_pairs x join public.profiles p on p.id = case when x.asker_id = (select auth.uid()) then x.other_id else x.asker_id end cross join lateral (select private.taste_state((select auth.uid()), p.id) as state) s
  where (select auth.uid()) in (x.asker_id, x.other_id) and p.deleted_at is null order by (s.state = 'asks_me') desc, 5 desc nulls last, x.asked_at desc limit 200;
$$;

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
select pg_temp.edit('public.how_we_stand(text)', true, 'together text)', 'together text, taste text)', E'\n  from public.profiles p where', E',\n    private.taste_state(auth.uid(), p.id)\n  from public.profiles p where');
select pg_temp.edit('private.follow_ends_match()', false, E'\n  return null;', E'\n  delete from public.taste_pairs where (asker_id = old.follower_id and other_id = old.followed_id) or (asker_id = old.followed_id and other_id = old.follower_id);\n  return null;');

create function private.bell_taste(p_user uuid) returns table (kind text, at timestamptz, unread boolean, who text, title text, season integer, episode integer, room_id bigint, words text)
language sql stable security definer set search_path = '' as $$
  select n.kind, n.at, n.seen_at is null, p.username, null::text, null::integer, null::integer, null::bigint, null::text from private.notices n join public.profiles p on p.id = n.actor_id
  where n.user_id = p_user and n.kind in ('taste_ask', 'taste_yes') and n.at > now() - interval '60 days' and private.taste_state(p_user, n.actor_id) = case n.kind when 'taste_ask' then 'asks_me' else 'on' end;
$$;
select pg_temp.edit('private.bell(uuid)', false, '  select * from private.bell_replies(p_user)', '  select * from private.bell_replies(p_user)' || E'\n  union all\n  select * from private.bell_taste(p_user)');

create function private.taste_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('comparing_taste', (select coalesce(jsonb_agg(jsonb_build_object('with', p.username, 'asked_by', case when x.asker_id = auth.uid() then 'you' else 'them' end, 'asked', x.asked_at, 'agreed', x.agreed_at) order by x.asked_at), '[]')
    from public.taste_pairs x join public.profiles p on p.id = case when x.asker_id = auth.uid() then x.other_id else x.asker_id end where auth.uid() in (x.asker_id, x.other_id)));
$$;
select pg_temp.edit('public.my_data()', false, 'private.replies_data()', 'private.replies_data() || private.taste_data()');

alter table public.taste_pairs enable row level security;
revoke all on public.taste_pairs from anon, authenticated, service_role;
grant select on public.taste_pairs to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.ask_taste(uuid, text), public.end_taste(text), public.taste_with(text), public.my_tastes(), public.how_we_stand(text) from public, anon, authenticated, service_role;
grant execute on function public.ask_taste(uuid, text) to service_role;
grant execute on function public.end_taste(text), public.taste_with(text), public.my_tastes(), public.how_we_stand(text) to authenticated;
