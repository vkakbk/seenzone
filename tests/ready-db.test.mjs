// Limits for each visitor, notes about problems, and the daily job.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { after, test } from "node:test";
import { admin, fails, ok, person, tag, visitor } from "./helpers.mjs";

const sql = (q) => { const r = spawnSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq"], { input: q, encoding: "utf8", windowsHide: true }); assert.equal(r.stderr, ""); return r.stdout.trim().split("\n").filter(Boolean); };
const mark = (n) => createHash("sha256").update(`${tag}${n}`).digest("hex").slice(0, 40);
const may = (who, what) => admin.rpc("visitor_may", { p_who: mark(who), p_what: what }).then(ok);
const note = (n, browser = false, words = "It broke") => admin.rpc("note_problem", { p_mark: mark(n), p_place: `test ${tag}`, p_words: words, p_browser: browser }).then(ok);
after(() => sql(`delete from private.problems where place = 'test ${tag}'; delete from private.visitor_counts where who in ('${[1, 2, 3].map(mark).join("','")}');`));

test("a visitor gets so many goes, even all at once, and someone else isn't affected", async () => {
  const goes = await Promise.all(Array.from({ length: 30 }, () => may(1, "code")));
  assert.equal(goes.filter(Boolean).length, 10);
  assert.equal(await may(1, "code"), false);
  assert.equal(await may(1, "guess"), true); // counted apart
  assert.equal(await may(2, "code"), true);
  sql(`update private.visitor_counts set since = since - interval '15 minutes' where who = '${mark(1)}';`);
  assert.equal(await may(1, "code"), true);
  await fails(admin.rpc("visitor_may", { p_who: mark(3), p_what: "everything" }), "unknown_limit");
  await fails(admin.rpc("visitor_may", { p_who: "short", p_what: "code" }), "unknown_limit");
});
test("a problem sets off one alert, not one each time, and comes back if it isn't fixed", async () => {
  assert.equal(await note("a"), true);
  assert.equal(await note("a"), false);
  const boss = await person("boss"), member = await person("mem");
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
  const listed = async () => ok(await boss.db.rpc("list_problems")).filter((p) => p.place === `test ${tag}`);
  const [one] = await listed();
  assert.deepEqual([one.times, one.words, one.browser], [2, "It broke", false]);
  assert.ok(ok(await boss.db.rpc("mod_waiting")) >= 1);
  ok(await boss.db.rpc("clear_problem", { p_id: one.id }));
  assert.deepEqual(await listed(), []);
  assert.equal(await note("a"), true); // it's back
  sql(`update private.problems set told_at = now() - interval '25 hours' where mark = '${mark("a")}';`);
  assert.equal(await note("a"), true); // still going a day later
  assert.equal(await note("b", true), false); // a browser's word alone never sets off an alert
  assert.equal((await listed()).length, 2);
  assert.deepEqual(ok(await member.db.rpc("list_problems")), []);
  await fails(member.db.rpc("clear_problem", { p_id: one.id }), "blocked");
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", member.id));
  assert.deepEqual(ok(await member.db.rpc("list_problems")), []); // moderators look after people, not faults
});
test("the daily job runs once however often it's asked, tidies up, and is missed when it stops", async () => {
  // Put aside whatever this computer's own runs were, and put them back.
  sql("create table private.daily_kept as table private.daily_runs; delete from private.daily_runs;");
  try {
    assert.equal(ok(await admin.rpc("daily_ok")), true); // a new site
    sql(`insert into private.visitor_counts values ('${mark(3)}', 'code', now() - interval '3 days', 1);`);
    const went = await Promise.all([1, 2, 3, 4].map(() => admin.rpc("start_daily").then(ok)));
    assert.equal(went.filter(Boolean).length, 1);
    assert.deepEqual(sql(`select 1 from private.visitor_counts where who = '${mark(3)}';`), []);
    ok(await admin.rpc("end_daily", { p_titles: 4 }));
    assert.deepEqual(sql("select titles, ended_at is not null from private.daily_runs;"), ["4|t"]);
    sql("update private.daily_runs set started_at = started_at - interval '3 days', ended_at = ended_at - interval '3 days';");
    assert.equal(ok(await admin.rpc("daily_ok")), false);
    assert.equal(ok(await admin.rpc("start_daily")), true);
    assert.equal(ok(await admin.rpc("daily_ok")), false); // starting isn't finishing
    ok(await admin.rpc("end_daily", { p_titles: 0 }));
    assert.equal(ok(await admin.rpc("daily_ok")), true);
  } finally { sql("delete from private.daily_runs; insert into private.daily_runs table private.daily_kept; drop table private.daily_kept;"); }
});
test("none of it can be reached from outside", async () => {
  const { db } = await person("out");
  for (const who of [visitor(), db]) for (const [name, args] of [["visitor_may", { p_who: mark(2), p_what: "code" }], ["note_problem", { p_mark: "x", p_place: "x", p_words: "x", p_browser: false }], ["start_daily", {}], ["end_daily", { p_titles: 1 }], ["daily_ok", {}], ["file_complaint", { p_code: "x", p_kind: "other", p_link: "", p_words: "x", p_name: "", p_email: "" }], ["complaint_status", { p_code: "x" }], ["complaints_due", {}]]) assert.ok((await who.rpc(name, args)).error, name);
});
