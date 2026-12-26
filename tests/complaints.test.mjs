// Complaints from anyone, and moderation records going after a year.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { after, before, test } from "node:test";
import { admin, fails, ok, person, tag } from "./helpers.mjs";

const psql = ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1"];
const sql = (input) => execFileSync("docker", psql, { encoding: "utf8", input }).trim();
const code = (n) => `${tag}${n}`.replace(/[^a-z0-9]/g, "").padEnd(24, "z").slice(0, 24);
const file = (n, kind = "copy", more = {}) => admin.rpc("file_complaint", { p_code: code(n), p_kind: kind, p_link: "/review/1", p_words: `Words of ${tag} ${n}`, p_name: "", p_email: "", ...more });
const status = async (n) => ok(await admin.rpc("complaint_status", { p_code: code(n) }))[0];
let boss, mod, member;
before(async () => {
  [boss, mod, member] = await Promise.all([person("boss"), person("mod"), person("mem")]);
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
});
after(() => sql(`delete from private.complaints where words like '%${tag}%';`));

test("a complaint: a day or a week to answer it, answered once, by an admin", async () => {
  const waiting = ok(await boss.db.rpc("mod_waiting"));
  ok(await file(1)); ok(await file(2, "private", { p_name: " Asha ", p_email: "asha@example.com" }));
  assert.equal(ok(await file(3, "other")), false); // one just came in, so no second alert
  const days = (c) => Math.round((Date.parse(c.due_at) - Date.parse(c.created_at)) / 86_400_000);
  assert.deepEqual([days(await status(1)), days(await status(2))], [7, 1]);
  assert.equal(ok(await boss.db.rpc("mod_waiting")), waiting + 3);
  const mine = async (who, answered = false) => ok(await who.db.rpc("list_complaints", { p_answered: answered })).filter((c) => c.words.includes(tag));
  const list = await mine(boss);
  assert.deepEqual(list.map((c) => c.kind), ["private", "copy", "other"]); // the most urgent first
  assert.deepEqual([list[0].name, list[0].email, list[1].name], ["Asha", "asha@example.com", null]);
  assert.deepEqual([await mine(mod), await mine(member)], [[], []]);
  assert.ok(!JSON.stringify(await status(2)).includes("sha")); // the private page doesn't repeat who sent it
  assert.ok(ok(await admin.rpc("complaints_due")) >= 1);
  const answer = (who, id, words = "Taken down.") => who.db.rpc("answer_complaint", { p_id: id, p_acted: true, p_answer: words });
  await fails(answer(mod, list[0].id), "blocked");
  assert.ok((await answer(boss, list[0].id, " ")).error);
  ok(await answer(boss, list[0].id));
  await fails(answer(boss, list[0].id, "Changed my mind"), "not_found");
  const s = await status(2);
  assert.deepEqual([s.acted, s.answer, !!s.answered_at], [true, "Taken down.", true]);
  assert.equal((await mine(boss, true)).length, 1);
  assert.equal(sql(`select count(*) from public.audit_log where before::text || after::text like '%${tag} 2%';`), "0"); // the log never has a copy
});
test("nonsense is turned away", async () => {
  assert.ok((await file(4, "copy", { p_words: "short" })).error);
  assert.ok((await file(5, "nothing")).error);
  assert.ok((await file(6, "copy", { p_code: "abc" })).error);
  assert.ok((await file(1)).error); // the same address twice
  assert.deepEqual(ok(await admin.rpc("complaint_status", { p_code: "abc" })), []);
});
test("moderation records go after a year, and not a day before", async () => {
  const at = (days) => `now() - interval '${days} days'`, who = `'${member.id}'`, by = `'${boss.id}'`;
  const made = sql(`begin;
    set local session_replication_role = replica;
    create temp table m (what text, id bigint, stays boolean);
    with b as (insert into public.bans (user_id, issued_by, reason, starts_at, ends_at) values (${who}, ${by}, 'ended long ago', ${at(400)}, ${at(393)}) returning id) insert into m select 'bans', id, false from b;
    with b as (insert into public.bans (user_id, issued_by, reason, starts_at, ends_at) values (${who}, ${by}, 'for good', ${at(400)}, null) returning id) insert into m select 'bans', id, true from b;
    with b as (insert into public.bans (user_id, issued_by, reason, starts_at, ends_at) values (${who}, ${by}, 'ended lately', ${at(400)}, ${at(300)}) returning id) insert into m select 'bans', id, true from b;
    with k as (insert into public.strikes (user_id, issued_by, rule, note, number, ban_id, created_at) select ${who}, ${by}, 'spam', 'a note', 1, id, ${at(400)} from m where what = 'bans' order by id returning id, ban_id) insert into m select 'strikes', k.id, m.stays from k join m on m.id = k.ban_id and m.what = 'bans';
    with k as (insert into public.strikes (user_id, issued_by, rule, note, number, created_at) values (${who}, ${by}, 'spam', 'a note', 1, ${at(364)}) returning id) insert into m select 'strikes', id, true from k;
    with k as (insert into public.strikes (user_id, issued_by, rule, note, number, created_at) values (${who}, ${by}, 'spam', 'a note', 1, ${at(367)}) returning id) insert into m select 'strikes', id, false from k;
    with a as (insert into public.appeals (user_id, target_type, target_id, body, status, decided_by, decided_at, created_at) select ${who}, 'strike', id, 'please think again', 'upheld', ${by}, ${at(366.5)}, ${at(367)} from m where what = 'strikes' returning id, target_id) insert into m select 'appeals', a.id, m.stays from a join m on m.id = a.target_id and m.what = 'strikes';
    with x as (insert into public.mutes (user_id, muted_by, until, created_at) values (${who}, ${by}, ${at(370)}, ${at(371)}), (${who}, ${by}, ${at(10)}, ${at(11)}) returning id, until) insert into m select 'mutes', id, until > ${at(100)} from x;
    with x as (insert into public.reports (reporter_id, target_type, target_id, reason, status, handled_by, handled_at, created_at) values (${who}, 'review', '-1', 'spam', 'dismissed', ${by}, ${at(370)}, ${at(371)}), (${who}, 'review', '-2', 'spam', 'open', null, null, ${at(400)}) returning id, status) insert into m select 'reports', id, status = 'open' from x;
    with x as (insert into public.audit_log (at, actor_id, action, target_table, target_id) values (${at(367)}, ${by}, 'update', 'test', '${tag}'), (${at(364)}, ${by}, 'update', 'test', '${tag}') returning id, at) insert into m select 'audit_log', id, at > ${at(365)} from x;
    set local session_replication_role = origin;
    select private.forget_old();
    create temp table left_over as select 'bans' as what, id from public.bans union all select 'strikes', id from public.strikes union all select 'appeals', id from public.appeals union all select 'mutes', id from public.mutes union all select 'reports', id from public.reports union all select 'audit_log', id from public.audit_log;
    select m.what || ' ' || m.stays || ' ' || (l.id is not null) from m left join left_over l using (what, id) order by m.what, m.stays, l.id;
    select 'copies ' || count(*) from public.audit_log where action <> 'erase' and before ->> 'note' = 'a note';
    rollback;`).split("\n").filter(Boolean);
  const rows = made.filter((l) => / (true|false) /.test(l));
  assert.equal(rows.length, 19, made.join("\n"));
  for (const row of rows) { const [, stays, there] = row.split(" "); assert.equal(there, stays, row); }
  assert.equal(made.at(-1), "copies 0");
});
test("nothing in the log can be deleted before its year is up, or changed at all", () => {
  const tried = (q) => spawnSync("docker", psql, { encoding: "utf8", input: `begin; insert into public.audit_log (at, action, target_table, target_id) values (now() - interval '364 days', 'update', 'test', '${tag}x'), (now() - interval '366 days', 'update', 'test', '${tag}y'); ${q}; rollback;`, windowsHide: true }).stderr;
  assert.match(tried(`delete from public.audit_log where target_id = '${tag}x'`), /cannot be changed/);
  assert.match(tried(`update public.audit_log set action = 'x' where target_id = '${tag}y'`), /cannot be changed/);
  assert.match(tried("truncate public.audit_log"), /cannot be changed/);
  assert.equal(tried(`delete from public.audit_log where target_id = '${tag}y'`), "");
});
