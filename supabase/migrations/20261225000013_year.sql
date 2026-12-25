-- Your year in review. Lengths, kinds and makers come from TMDB once and are kept, so a long list doesn't mean asking hundreds of times.

alter table public.titles
  add column minutes integer check (minutes between 1 and 6000), -- a film, or one ordinary episode of a show
  add column kinds text[] not null default '{}',
  add column makers text[] not null default '{}',
  add column facts_at timestamptz;

create function public.save_facts(p_facts jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.titles t set minutes = x.minutes, kinds = coalesce(x.kinds, '{}'), makers = coalesce(x.makers, '{}'), facts_at = now()
  from jsonb_to_recordset(p_facts) as x (type public.media_type, id integer, minutes integer, kinds text[], makers text[])
  where t.media_type = x.type and t.tmdb_id = x.id;
$$;

create function public.my_years() returns table (year integer, titles bigint)
language sql stable security definer set search_path = '' as $$
  select extract(year from s.seen_at at time zone 'UTC')::integer, count(distinct s.title_id) from public.seen s where s.user_id = (select auth.uid()) group by 1 order by 1 desc;
$$;

-- One line for each film, and one for each show in each month. Facts older than three months are fetched again, in case TMDB has filled a gap.
create function public.my_year(p_year integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select s.title_id, extract(month from s.seen_at at time zone 'UTC')::integer as month, count(*) as times, min(s.seen_at) as first
    from public.seen s where s.user_id = (select auth.uid())
      and s.seen_at >= make_timestamptz(p_year, 1, 1, 0, 0, 0, 'UTC') and s.seen_at < make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'UTC')
    group by 1, 2)
  select jsonb_build_object(
    'reviews', (select count(*) from public.reviews r where r.user_id = (select auth.uid()) and r.status = 'visible' and r.deleted_at is null
      and r.created_at >= make_timestamptz(p_year, 1, 1, 0, 0, 0, 'UTC') and r.created_at < make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'UTC')),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('type', t.media_type, 'id', t.tmdb_id, 'name', t.name, 'poster', t.poster_path, 'year', t.year, 'month', m.month, 'times', m.times, 'first', m.first,
      'minutes', t.minutes, 'kinds', t.kinds, 'makers', t.makers, 'known', coalesce(t.facts_at > now() - interval '90 days', false),
      'rating', (select round(avg(g.value), 1) from public.ratings g where g.user_id = (select auth.uid()) and g.title_id = t.id)) order by m.first, t.id), '[]')
      from mine m join public.titles t on t.id = m.title_id));
$$;

revoke execute on function public.save_facts(jsonb), public.my_years(), public.my_year(integer) from public, anon, authenticated, service_role;
grant execute on function public.save_facts(jsonb) to service_role;
grant execute on function public.my_years(), public.my_year(integer) to authenticated;
