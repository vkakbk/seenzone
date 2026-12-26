-- Limits for each visitor, a list of things that went wrong, and a daily job.

-- 1. Limits for each visitor. "who" is a fingerprint made by the site, never an address.
create table private.visitor_counts (
  who text not null,
  what text not null,
  since timestamptz not null,
  times integer not null default 0,
  primary key (who, what, since)
);
create index visitor_counts_since on private.visitor_counts (since);

-- One more go at something. False means they've had enough for now. Tries that are turned away don't make the wait longer.
create function public.visitor_may(p_who text, p_what text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  most integer; span interval; started timestamptz; had integer;
begin
  select l.most, l.span into most, span from (values
    ('code', 10, interval '15 minutes'),         -- codes one visitor can ask for
    ('code_day', 40, interval '1 day'),
    ('code_to', 10, interval '1 hour'),          -- codes one address can be sent, whoever asks
    ('guess', 20, interval '15 minutes'),        -- codes one visitor can try
    ('guess_for', 40, interval '15 minutes'),    -- tries at one address, whoever tries
    ('problem', 10, interval '1 hour')           -- problems one browser can report
  ) as l (what, most, span) where l.what = p_what;
  if most is null or coalesce(length(p_who), 0) not between 16 and 64 then raise exception 'unknown_limit'; end if;
  started := date_bin(span, now(), timestamptz '2020-01-01 00:00+00');
  delete from private.visitor_counts where since < now() - interval '1 day' and what <> 'code_day' or since < now() - interval '2 days';
  insert into private.visitor_counts as c (who, what, since, times) values (p_who, p_what, started, 1)
    on conflict (who, what, since) do update set times = c.times + 1 where c.times < most
    returning times into had;
  return had is not null;
end $$;

-- 2. Things that went wrong. The same problem is one row with a count.
create table private.problems (
  id bigint generated always as identity primary key,
  mark text not null unique,
  place text not null check (length(place) <= 200),
  words text not null check (length(words) <= 500),
  browser boolean not null default false,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  times integer not null default 1,
  told_at timestamptz,
  done boolean not null default false
);

-- True when it's worth telling someone: it's new, it came back after being ticked off, or it's still going a day later. Never for a browser's own report, which anyone could send.
create function public.note_problem(p_mark text, p_place text, p_words text, p_browser boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare row private.problems;
begin
  delete from private.problems where last_at < now() - interval '30 days';
  -- Somebody making things up in a browser can't fill the list.
  if p_browser and not exists (select 1 from private.problems where mark = p_mark) and (select count(*) from private.problems where browser) >= 100 then return false; end if;
  insert into private.problems as p (mark, place, words, browser) values (left(p_mark, 64), left(p_place, 200), left(p_words, 500), p_browser)
    on conflict (mark) do update set last_at = now(), words = excluded.words, times = p.times + 1,
      told_at = case when p.done then null else p.told_at end, done = false
    returning * into row;
  if p_browser or row.told_at > now() - interval '1 day' then return false; end if;
  update private.problems set told_at = now() where id = row.id;
  return true;
end $$;

create function public.list_problems() returns table (id bigint, place text, words text, browser boolean, first_at timestamptz, last_at timestamptz, times integer)
language sql stable security definer set search_path = '' as $$
  select p.id, p.place, p.words, p.browser, p.first_at, p.last_at, p.times from private.problems p
  where not p.done and private.has_role('{admin,superadmin}') order by p.browser, p.last_at desc limit 100;
$$;

create function public.clear_problem(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  update private.problems set done = true where id = p_id;
end $$;

-- Problems on our side count towards the number next to "Moderate". Ones a browser sent don't.
create or replace function public.mod_waiting() returns bigint
language sql stable security definer set search_path = '' as $$
  select case when private.has_role('{moderator,admin,superadmin}') then (select w.reviews + w.messages + w.lists + w.appeals + w.replies from private.waiting() w) else 0 end
    + case when private.has_role('{admin,superadmin}') then (select count(*) from private.problems where not done and not browser) else 0 end;
$$;

-- 3. The daily job.
create table private.daily_runs (
  started_at timestamptz primary key default now(),
  ended_at timestamptz,
  titles integer
);

-- False if there was a run in the last 6 hours, so asking again and again does nothing.
create function public.start_daily() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('daily', 0));
  if exists (select 1 from private.daily_runs where started_at > now() - interval '6 hours') then return false; end if;
  delete from private.daily_runs where started_at < now() - interval '60 days';
  -- Things that are otherwise only cleared when somebody next does something.
  delete from private.action_log where at < now() - interval '1 day';
  delete from private.visitor_counts where since < now() - interval '2 days';
  delete from private.problems where last_at < now() - interval '30 days';
  insert into private.daily_runs default values;
  return true;
end $$;

create function public.end_daily(p_titles integer) returns void
language sql security definer set search_path = '' as $$
  update private.daily_runs set ended_at = now(), titles = p_titles where started_at = (select max(started_at) from private.daily_runs);
$$;

-- For the check-up page: is the daily job still finishing? Yes if it has never run, as on a new site.
create function public.daily_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from private.daily_runs)
    or coalesce((select max(ended_at) from private.daily_runs), (select min(started_at) from private.daily_runs)) > now() - interval '50 hours';
$$;

alter table private.visitor_counts enable row level security;
alter table private.problems enable row level security;
alter table private.daily_runs enable row level security;
revoke all on private.visitor_counts, private.problems, private.daily_runs from public, anon, authenticated;

revoke execute on function public.visitor_may(text, text), public.note_problem(text, text, text, boolean), public.start_daily(), public.end_daily(integer), public.daily_ok() from public, anon, authenticated;
grant execute on function public.visitor_may(text, text), public.note_problem(text, text, text, boolean), public.start_daily(), public.end_daily(integer), public.daily_ok() to service_role;
revoke execute on function public.list_problems(), public.clear_problem(bigint), public.mod_waiting() from public, anon;
grant execute on function public.list_problems(), public.clear_problem(bigint), public.mod_waiting() to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
