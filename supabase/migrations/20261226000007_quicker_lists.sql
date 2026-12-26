-- The same answers as before, worked out with less effort for people with thousands of titles.

create or replace function pg_temp.edit(p_fn regprocedure, variadic p_pairs text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  for i in 1 .. cardinality(p_pairs) by 2 loop
    if strpos(d, p_pairs[i]) = 0 then raise exception '% has no: %', p_fn, p_pairs[i]; end if;
    d := replace(d, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute d;
end $$;

-- The search is taken apart once, not once for every title.
create function private.search_words(p text) returns text[]
language sql immutable set search_path = '' as $$ select array_remove(regexp_split_to_array(private.plain(left(p, 100)), '\s+'), '') $$;

select pg_temp.edit(f, '(coalesce(trim(p_search), '''') = '''' or private.has_words(t.name, left(trim(p_search), 100)))',
  '(coalesce(trim(p_search), '''') = '''' or not exists (select from unnest((select private.search_words(p_search))) w where strpos(lower(extensions.unaccent(''extensions.unaccent''::regdictionary, t.name)), w) = 0))')
from unnest(array['public.my_seen(integer, integer, text, text, public.media_type)', 'public.my_want_list(integer, integer, text, text, public.media_type)']::regprocedure[]) f;
drop function private.has_words(text, text);

-- People are counted straight from the titles, without packing them all up in between.
select pg_temp.edit('public.my_all_time()',
  'private.top_people((select jsonb_agg(jsonb_build_object(''who'', d, ''rating'', rating)) from mine, jsonb_array_elements(directors) d where media_type = ''movie''), 2)',
  '(select coalesce(jsonb_agg(to_jsonb(x) order by x.count desc, x.rating desc nulls last, x.name), ''[]'') from (select (d->>''id'')::integer as id, max(d->>''name'') as name, max(d->>''photo'') as photo, count(*) as count, round(avg(rating), 1) as rating
      from mine, jsonb_array_elements(directors) d where media_type = ''movie'' group by 1 having count(*) > 1 order by 4 desc, 5 desc nulls last, 2 limit 10) x)',
  'private.top_people((select jsonb_agg(jsonb_build_object(''who'', l, ''rating'', rating)) from mine, jsonb_array_elements(leads) l), 2)',
  '(select coalesce(jsonb_agg(to_jsonb(x) order by x.count desc, x.rating desc nulls last, x.name), ''[]'') from (select (l->>''id'')::integer as id, max(l->>''name'') as name, max(l->>''photo'') as photo, count(*) as count, round(avg(rating), 1) as rating
      from mine, jsonb_array_elements(leads) l group by 1 having count(*) > 1 order by 4 desc, 5 desc nulls last, 2 limit 10) x)');
drop function private.top_people(jsonb, integer);

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
