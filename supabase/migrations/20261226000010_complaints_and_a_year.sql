-- Complaints from anyone, member or not, and an end date for moderation records.

-- 1. Complaints. No copy goes in the log, which can't be edited.
create table private.complaints (
  id bigint generated always as identity primary key,
  code text not null unique check (code ~ '^[a-z0-9]{24}$'), -- the end of its private page's address
  kind text not null check (kind in ('private', 'harm', 'child', 'copy', 'law', 'site', 'other')),
  link text check (length(link) <= 300),
  words text not null check (length(btrim(words)) between 10 and 3000),
  name text check (length(name) <= 100),
  email text check (length(email) <= 254),
  created_at timestamptz not null default now(),
  due_at timestamptz not null,
  acted boolean,
  answer text check (length(btrim(answer)) between 3 and 2000),
  answered_by uuid references public.profiles (id) on delete restrict,
  answered_at timestamptz,
  check ((answered_at is null) = (answer is null) and (answered_at is null) = (acted is null))
);
create index complaints_open on private.complaints (due_at) where answered_at is null;
create index complaints_answered_by on private.complaints (answered_by);
alter table private.complaints enable row level security;
revoke all on private.complaints from public, anon, authenticated;

-- True when it's worth an alert: not if another came in during the last 10 minutes, so nobody can make a phone ring all night.
create function public.file_complaint(p_code text, p_kind text, p_link text, p_words text, p_name text, p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_quiet boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('complaints', 0));
  if (select count(*) from private.complaints where answered_at is null) >= 500 then raise exception 'too_many'; end if;
  v_quiet := not exists (select 1 from private.complaints where created_at > now() - interval '10 minutes');
  insert into private.complaints (code, kind, link, words, name, email, due_at)
  values (p_code, p_kind, nullif(btrim(p_link), ''), btrim(p_words), nullif(btrim(p_name), ''), nullif(btrim(p_email), ''),
    now() + case when p_kind in ('private', 'harm', 'child') then interval '24 hours' else interval '7 days' end);
  return v_quiet;
end $$;

-- For whoever has the private link. It doesn't repeat their name or email.
create function public.complaint_status(p_code text) returns table (kind text, link text, words text, created_at timestamptz, due_at timestamptz, acted boolean, answer text, answered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.kind, c.link, c.words, c.created_at, c.due_at, c.acted, c.answer, c.answered_at from private.complaints c where c.code = p_code;
$$;

create function public.list_complaints(p_answered boolean) returns table (id bigint, mark text, kind text, link text, words text, name text, email text, created_at timestamptz, due_at timestamptz, acted boolean, answer text, answered_by text, answered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, upper(left(c.code, 6)), c.kind, c.link, c.words, c.name, c.email, c.created_at, c.due_at, c.acted, c.answer, p.username, c.answered_at
  from private.complaints c left join public.profiles p on p.id = c.answered_by
  where (c.answered_at is not null) = p_answered and private.has_role('{admin,superadmin}')
  order by c.answered_at desc nulls last, c.due_at, c.id limit 100;
$$;

create function public.answer_complaint(p_id bigint, p_acted boolean, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('{admin,superadmin}') then raise exception 'blocked'; end if;
  update private.complaints set acted = p_acted, answer = btrim(p_answer), answered_by = auth.uid(), answered_at = now() where id = p_id and answered_at is null;
  if not found then raise exception 'not_found'; end if;
end $$;

-- How many have less than a day left, or are late. The daily job asks.
create function public.complaints_due() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from private.complaints where answered_at is null and due_at < now() + interval '24 hours';
$$;

create or replace function public.mod_waiting() returns bigint
language sql stable security definer set search_path = '' as $$
  select case when private.has_role('{moderator,admin,superadmin}') then (select w.reviews + w.messages + w.lists + w.appeals + w.replies from private.waiting() w) else 0 end
    + case when private.has_role('{admin,superadmin}') then (select count(*) from private.problems where not done and not browser) + (select count(*) from private.complaints where answered_at is null) else 0 end;
$$;

create or replace function pg_temp.edit(p_fn regprocedure, variadic p_pairs text[]) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  for i in 1 .. cardinality(p_pairs) / 2 loop
    if strpos(v, p_pairs[i * 2 - 1]) = 0 then raise exception 'not in %: %', p_fn, p_pairs[i * 2 - 1]; end if;
    v := replace(v, p_pairs[i * 2 - 1], p_pairs[i * 2]);
  end loop;
  execute v;
end $$;
select pg_temp.edit('public.visitor_may(text, text)', $a$    ('problem', 10, interval '1 hour')           -- problems one browser can report$a$, $b$    ('problem', 10, interval '1 hour'),          -- problems one browser can report
    ('complaint', 5, interval '1 day')$b$);

-- 2. A year. The log still can't be changed, and nothing in it can be deleted before it's a year old, whoever asks.
drop trigger audit_log_is_permanent on public.audit_log;
create trigger audit_log_is_permanent before update or truncate on public.audit_log for each statement execute function private.refuse_change();
create trigger audit_log_keeps_a_year before delete on public.audit_log for each row when (old.at > now() - interval '1 year') execute function private.refuse_change();
create index audit_log_at on public.audit_log (at);

-- When a ban stopped counting. Null while it's running.
create function private.ban_over(b public.bans) returns timestamptz
language sql immutable set search_path = '' as $$ select least(b.lifted_at, b.ends_at); $$;

create function private.forget_old() returns void
language plpgsql security definer set search_path = '' as $$
declare v_before timestamptz := now() - interval '1 year';
begin
  -- Noted by record number only, like erasing an account. Otherwise the log would keep a fresh copy for another year.
  perform set_config('seenzone.erasing', 'on', true);
  delete from public.appeals a where a.decided_at < v_before and case a.target_type
    -- Something still removed keeps its answer, because it can only be appealed once.
    when 'review' then not exists (select 1 from public.reviews r where r.id = a.target_id and r.status = 'removed')
    when 'list' then not exists (select 1 from public.lists l where l.id = a.target_id and l.status = 'removed')
    when 'strike' then not exists (select 1 from public.strikes k left join public.bans b on b.id = k.ban_id where k.id = a.target_id and (k.created_at >= v_before or (b.id is not null and coalesce(private.ban_over(b) >= v_before, true))))
    else not exists (select 1 from public.bans b where b.id = a.target_id and coalesce(private.ban_over(b) >= v_before, true)) end;
  delete from public.strikes k where k.created_at < v_before
    and not exists (select 1 from public.bans b where b.id = k.ban_id and coalesce(private.ban_over(b) >= v_before, true))
    and not exists (select 1 from public.appeals a where a.target_type = 'strike' and a.target_id = k.id);
  delete from public.bans b where private.ban_over(b) < v_before and not exists (select 1 from public.strikes k where k.ban_id = b.id)
    and not exists (select 1 from public.appeals a where a.target_type = 'ban' and a.target_id = b.id);
  delete from public.mutes where until < v_before;
  delete from public.reports where status <> 'open' and handled_at < v_before;
  -- What a message said before it was edited, and messages their author deleted that were only kept because of a report.
  update public.messages m set first_body = null where m.first_body is not null and m.edited_at < v_before
    and not exists (select 1 from public.reports r where r.target_type = 'message' and r.target_id = m.id::text and r.status = 'open');
  delete from public.messages m where m.taken_back_at < v_before
    and not exists (select 1 from public.reports r where r.target_type = 'message' and r.target_id = m.id::text and r.status = 'open');
  delete from private.complaints where answered_at < v_before;
  perform set_config('seenzone.erasing', '', true);
  delete from public.audit_log where at < v_before;
end $$;

select pg_temp.edit('public.start_daily()', $a$  insert into private.daily_runs default values;$a$, $b$  perform private.forget_old();
  insert into private.daily_runs default values;$b$);

revoke execute on function public.file_complaint(text, text, text, text, text, text), public.complaint_status(text), public.complaints_due() from public, anon, authenticated;
grant execute on function public.file_complaint(text, text, text, text, text, text), public.complaint_status(text), public.complaints_due() to service_role;
revoke execute on function public.list_complaints(boolean), public.answer_complaint(bigint, boolean, text) from public, anon;
grant execute on function public.list_complaints(boolean), public.answer_complaint(bigint, boolean, text) to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_staff(), private.may_listen(text) to authenticated;
