-- Sorting and searching My list and "Want to watch".

create extension if not exists unaccent with schema extensions;

-- "Amélie" is found by typing "amelie".
create function private.plain(p text) returns text
language sql immutable parallel safe set search_path = '' as $$ select lower(extensions.unaccent('extensions.unaccent'::regdictionary, p)) $$;
-- Every word has to be in there somewhere, in any order.
create function private.has_words(p_name text, p_search text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select not exists (select from regexp_split_to_table(private.plain(p_search), '\s+') w where strpos(private.plain(p_name), w) = 0);
$$;
-- "The Matrix" goes under M.
create function private.shelf_name(p text) returns text
language sql immutable parallel safe set search_path = '' as $$ select regexp_replace(private.plain(p), '^(the|an|a) (?=.)', '') $$;

drop function public.my_seen(integer, integer);
create function public.my_seen(p_limit integer, p_offset integer, p_sort text default 'marked', p_search text default null, p_type public.media_type default null)
returns table (media_type public.media_type, tmdb_id integer, name text, poster_path text, year integer, items bigint, last_seen timestamptz, last_watched date, rating numeric, total bigint)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select s.title_id, count(*) as items, max(s.seen_at) as last_seen, max(s.watched_on) as watched from public.seen s where s.user_id = (select auth.uid()) group by 1),
  again as materialized (
    select s.title_id, max(r.watched_on) as watched from public.seen s join public.rewatches r on r.seen_id = s.id where s.user_id = (select auth.uid()) group by 1),
  -- A show's rating is the average of its seasons, as everywhere else.
  stars as materialized (select g.title_id, round(avg(g.value), 1) as value from public.ratings g where g.user_id = (select auth.uid()) group by 1),
  rows as (
    select t.id, t.media_type, t.tmdb_id, t.name, t.poster_path, t.year, m.items, m.last_seen, greatest(m.watched, a.watched) as last_watched, x.value as rating
    from mine m join public.titles t on t.id = m.title_id left join again a on a.title_id = t.id left join stars x on x.title_id = t.id
    where (p_type is null or t.media_type = p_type) and (coalesce(trim(p_search), '') = '' or private.has_words(t.name, left(trim(p_search), 100))))
  select r.media_type, r.tmdb_id, r.name, r.poster_path, r.year, r.items, r.last_seen, r.last_watched, r.rating, count(*) over ()
  from rows r order by
    case when p_sort = 'watched' then r.last_watched end desc nulls last,
    case when p_sort = 'rating' then r.rating end desc nulls last,
    case when p_sort = 'title' then private.shelf_name(r.name) end,
    case when p_sort = 'new' then r.year end desc nulls last,
    case when p_sort = 'old' then r.year end nulls last,
    r.last_seen desc, r.id desc
  limit least(p_limit, 100) offset p_offset;
$$;

drop function public.my_want_list(integer, integer);
create function public.my_want_list(p_limit integer, p_offset integer, p_sort text default 'marked', p_search text default null, p_type public.media_type default null)
returns table (media_type public.media_type, tmdb_id integer, name text, poster_path text, year integer, total bigint)
language sql stable security definer set search_path = '' as $$
  select t.media_type, t.tmdb_id, t.name, t.poster_path, t.year, count(*) over ()
  from public.want_list w join public.titles t on t.id = w.title_id
  where w.user_id = (select auth.uid()) and (p_type is null or t.media_type = p_type) and (coalesce(trim(p_search), '') = '' or private.has_words(t.name, left(trim(p_search), 100)))
  order by
    case when p_sort = 'title' then private.shelf_name(t.name) end,
    case when p_sort = 'new' then t.year end desc nulls last,
    case when p_sort = 'old' then t.year end nulls last,
    w.added_at desc, t.id desc
  limit least(p_limit, 100) offset p_offset;
$$;

revoke execute on function public.my_seen(integer, integer, text, text, public.media_type), public.my_want_list(integer, integer, text, text, public.media_type) from public, anon, authenticated, service_role;
grant execute on function public.my_seen(integer, integer, text, text, public.media_type), public.my_want_list(integer, integer, text, text, public.media_type) to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
