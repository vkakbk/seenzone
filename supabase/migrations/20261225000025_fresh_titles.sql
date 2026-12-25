-- TMDB lets us keep its details for six months at most. Names, posters and years are looked up again after five, and titles nobody uses any more are dropped.

alter table public.titles add column tried_at timestamptz;
create index titles_refreshed_idx on public.titles (refreshed_at);

/* True when nothing on Seenzone points at this title. A test checks that every table that can is in here. */
create function private.unused(p_title bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select not (exists (select 1 from public.seen where title_id = p_title) or exists (select 1 from public.want_list where title_id = p_title)
    or exists (select 1 from public.reviews where title_id = p_title) or exists (select 1 from public.ratings where title_id = p_title)
    or exists (select 1 from public.rooms where title_id = p_title) or exists (select 1 from public.favourites where title_id = p_title)
    or exists (select 1 from public.list_items where title_id = p_title) or exists (select 1 from public.not_for_me where title_id = p_title)
    or exists (select 1 from public.stopped_shows where title_id = p_title) or exists (select 1 from public.featured_titles where title_id = p_title)
    or exists (select 1 from public.profiles where picture_title = p_title));
$$;

/* The next few to look up. Two servers asking at once get different ones, and one that fails isn't tried again for an hour. */
create function public.stale_titles(p_limit integer) returns table (type public.media_type, id integer)
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.titles t where t.id in (select x.id from public.titles x where x.refreshed_at < now() - interval '150 days' order by x.refreshed_at limit p_limit for update skip locked) and private.unused(t.id);
  return query update public.titles t set tried_at = now()
    where t.id in (select x.id from public.titles x where x.refreshed_at < now() - interval '150 days' and (x.tried_at is null or x.tried_at < now() - interval '1 hour')
      order by x.refreshed_at limit least(p_limit, 100) for update skip locked)
    returning t.media_type, t.tmdb_id;
end $$;

/* Facts for the year in review are asked for again when someone needs them. A title TMDB has removed keeps its name, so people's reviews still make sense, and loses the rest. */
create function public.refresh_titles(p_titles jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.titles t set name = case when x.gone then t.name else x.name end, poster_path = case when not x.gone then x.poster end, year = case when x.gone then t.year else x.year end,
    minutes = null, kinds = '{}', makers = '{}', facts_at = null, refreshed_at = now(), tried_at = null
  from jsonb_to_recordset(p_titles) as x (type public.media_type, id integer, name text, poster text, year integer, gone boolean)
  where t.media_type = x.type and t.tmdb_id = x.id and (x.gone or length(x.name) > 0);
$$;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
revoke execute on function public.stale_titles(integer), public.refresh_titles(jsonb) from public, anon, authenticated;
grant execute on function public.stale_titles(integer), public.refresh_titles(jsonb) to service_role;
