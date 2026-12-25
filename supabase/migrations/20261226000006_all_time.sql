-- All-time stats: everything you've marked and rated, dated or not.

alter table public.titles
  add column countries text[] not null default '{}',
  add column directors jsonb not null default '[]', -- films only: [{id, name, photo}]
  add column leads jsonb not null default '[]';     -- the ten billed first
-- Looked up again, a few at a time, when someone opens their stats.
update public.titles set facts_at = null where facts_at is not null;

create or replace function public.save_facts(p_facts jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.titles t set minutes = x.minutes, kinds = coalesce(x.kinds, '{}'), makers = coalesce(x.makers, '{}'),
    countries = coalesce(x.countries, '{}'), directors = coalesce(x.directors, '[]'), leads = coalesce(x.leads, '[]'), facts_at = now()
  from jsonb_to_recordset(p_facts) as x (type public.media_type, id integer, minutes integer, kinds text[], makers text[], countries text[], directors jsonb, leads jsonb)
  where t.media_type = x.type and t.tmdb_id = x.id;
$$;

create or replace function public.refresh_titles(p_titles jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.titles t set name = case when x.gone then t.name else x.name end, poster_path = case when not x.gone then x.poster end, year = case when x.gone then t.year else x.year end,
    minutes = null, kinds = '{}', makers = '{}', countries = '{}', directors = '[]', leads = '[]', facts_at = null, refreshed_at = now(), tried_at = null
  from jsonb_to_recordset(p_titles) as x (type public.media_type, id integer, name text, poster text, year integer, gone boolean)
  where t.media_type = x.type and t.tmdb_id = x.id and (x.gone or length(x.name) > 0);
$$;

/* The most-watched people. Being in one thing doesn't make somebody a favourite. */
create function private.top_people(p_mine jsonb, p_least integer) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'photo', x.photo, 'count', x.n, 'rating', x.rating) order by x.n desc, x.rating desc nulls last, x.name), '[]')
  from (select (p.who->>'id')::integer as id, max(p.who->>'name') as name, max(p.who->>'photo') as photo, count(*) as n, round(avg(p.rating), 1) as rating
    from jsonb_to_recordset(p_mine) as p (who jsonb, rating numeric) group by 1 having count(*) >= p_least order by n desc, rating desc nulls last, name limit 10) x;
$$;

create function public.my_all_time() returns jsonb
language sql stable security definer set search_path = '' as $$
  with marks as materialized (select s.id, s.title_id, s.media_type from public.seen s where s.user_id = (select auth.uid())),
  again as materialized (select m.title_id, count(*) as times from marks m join public.rewatches r on r.seen_id = m.id group by 1),
  stars as materialized (select g.title_id, avg(g.value) as value from public.ratings g where g.user_id = (select auth.uid()) group by 1),
  mine as materialized (
    select t.*, m.items, coalesce(a.times, 0) as again, x.value as rating, coalesce(t.facts_at > now() - interval '90 days', false) as known
    from (select title_id, count(*) as items from marks group by 1) m join public.titles t on t.id = m.title_id left join again a on a.title_id = t.id left join stars x on x.title_id = t.id)
  select jsonb_build_object(
    'films', (select count(*) from mine where media_type = 'movie'),
    'shows', (select count(*) from mine where media_type = 'tv'),
    'episodes', (select coalesce(sum(items), 0) from mine where media_type = 'tv'),
    'again', (select coalesce(sum(again), 0) from mine where media_type = 'movie'),
    'minutes', (select coalesce(sum(minutes * (items + again)), 0) from mine),
    'reviews', (select count(*) from public.reviews r where r.user_id = (select auth.uid()) and r.status = 'visible' and r.deleted_at is null),
    'average', (select round(avg(g.value), 1) from public.ratings g where g.user_id = (select auth.uid())),
    'spread', (select jsonb_agg((select count(*) from public.ratings g where g.user_id = (select auth.uid()) and g.value = n) order by n) from generate_series(1, 10) n),
    'decades', (select coalesce(jsonb_agg(jsonb_build_object('name', d.decade, 'count', d.n) order by d.decade), '[]') from (select year / 10 * 10 as decade, count(*) as n from mine where year is not null group by 1) d),
    'countries', (select coalesce(jsonb_agg(jsonb_build_object('name', c.country, 'count', c.n) order by c.n desc, c.country), '[]') from (select country, count(*) as n from mine, unnest(mine.countries) country group by 1) c),
    'kinds', (select coalesce(jsonb_agg(jsonb_build_object('name', k.kind, 'count', k.n) order by k.n desc, k.kind), '[]') from (select kind, count(*) as n from mine, unnest(mine.kinds) kind group by 1 order by 2 desc, 1 limit 10) k),
    'directors', private.top_people((select jsonb_agg(jsonb_build_object('who', d, 'rating', rating)) from mine, jsonb_array_elements(directors) d where media_type = 'movie'), 2),
    'leads', private.top_people((select jsonb_agg(jsonb_build_object('who', l, 'rating', rating)) from mine, jsonb_array_elements(leads) l), 2),
    'left', (select count(*) from mine where not known),
    'ask', (select coalesce(jsonb_agg(jsonb_build_object('type', x.media_type, 'id', x.tmdb_id, 'minutes', x.minutes, 'kinds', x.kinds, 'makers', x.makers)), '[]') from (select * from mine where not known order by id desc limit 60) x));
$$;

revoke execute on function public.my_all_time(), public.save_facts(jsonb), public.refresh_titles(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.my_all_time() to authenticated;
grant execute on function public.save_facts(jsonb), public.refresh_titles(jsonb) to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
