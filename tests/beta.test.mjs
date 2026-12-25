// Act 4: strikes, bans, appeals, roles, invites and featured titles.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import { admin, fails, ok, person, tag, visitor } from "./helpers.mjs";

let mod, mod2, chief, boss;
const handle = (name) => `${name}_${tag}`.slice(0, 20);
const role = (p, r) => admin.from("profiles").update({ role: r }).eq("id", p.id).then(ok);
const strike = (by, name, from = null) => by.db.rpc("give_strike", { p_username: handle(name), p_rule: "abuse", p_note: "Called someone names", p_from: from }).single();
const standing = async (p) => ok(await p.db.rpc("my_standing"));
const notices = async (p) => ok(await p.db.rpc("my_notices").single());
const see = (user, id) => admin.rpc("mark_seen", { p_user: user, p_type: "movie", p_tmdb_id: id, p_name: "Film", p_poster: null, p_year: 2026, p_season: null, p_episodes: null });
const film = 950_000_000 + Math.floor(Math.random() * 40_000_000);
/** Runs in a transaction that is rolled back, for settings the whole site shares. */
const inTransaction = (sql) => execFileSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-AtqX", "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input: `begin; ${sql}; rollback;` }).trim().split(/\r?\n/);

before(async () => {
  [mod, mod2, chief, boss] = await Promise.all(["bmod", "bmod2", "bchief", "bboss"].map((n) => person(n)));
  await Promise.all([role(mod, "moderator"), role(mod2, "moderator"), role(chief, "admin"), role(boss, "superadmin")]);
});

test("the ladder: warning, a day, a week, for good", async () => {
  const p = await person("lad");
  const days = [];
  for (let i = 1; i <= 4; i++) {
    const r = ok(await strike(mod, "lad"));
    assert.equal(r.number, i);
    days.push(r.banned_until && Math.round((Date.parse(r.banned_until) - Date.now()) / 86_400_000));
    if (i === 1) { assert.equal((await notices(p)).banned, false); ok(await see(p.id, film)); }
    if (i === 2) assert.equal((await see(p.id, film)).error?.code, "42501");
  }
  assert.deepEqual(days, [null, 1, 7, null]);
  assert.deepEqual(await notices(p), { unread: 4, banned: true, banned_until: null });
  ok(await p.db.rpc("read_notices"));
  assert.equal((await notices(p)).unread, 0);
});
test("two strikes at once can't both be the first", async () => {
  await person("race");
  const both = (await Promise.all([strike(mod, "race"), strike(mod2, "race")])).map(ok);
  assert.deepEqual(both.map((r) => r.number).sort(), [1, 2]);
});
test("old strikes stop counting", async () => {
  const p = await person("old");
  ok(await strike(mod, "old"));
  const [count] = inTransaction(`update public.strikes set created_at = now() - interval '91 days' where user_id = '${p.id}'; select private.live_strikes('${p.id}')`);
  assert.equal(count, "0");
});
test("who can do what to whom", async () => {
  const p = await person("plain");
  await fails(strike(p, "bmod"), "blocked");
  await fails(strike(mod, "bmod"), "staff_target");  // yourself
  await fails(strike(mod, "bmod2"), "staff_target"); // each other
  await fails(strike(chief, "bboss"), "staff_target");
  const ban = (by) => by.db.rpc("ban_person", { p_username: handle("plain"), p_reason: "Threats", p_days: 30 });
  await fails(ban(mod), "blocked");
  ok(await ban(chief));
  await fails(mod.db.rpc("undo_penalty", { p_type: "ban", p_id: 1 }), "blocked");
  const promote = (by, to = "moderator") => by.db.rpc("set_role", { p_username: handle("plain"), p_role: to });
  await fails(promote(chief), "blocked");
  await fails(promote(boss), "banned_target");
  const id = ok(await admin.from("bans").select("id").eq("user_id", p.id).single()).id;
  ok(await chief.db.rpc("undo_penalty", { p_type: "ban", p_id: id }));
  await fails(promote(boss, "superadmin"), "blocked");
  ok(await promote(boss));
  assert.equal(ok(await p.db.rpc("mod_overview").single()).invite_only !== undefined, true);
  // A moderator who gets banned loses the job at once
  ok(await boss.db.rpc("ban_person", { p_username: handle("plain"), p_reason: "Threats", p_days: 1 }));
  await fails(p.db.rpc("find_people", { p_query: "" }), "blocked");
  assert.equal(ok(await p.db.rpc("mod_waiting")), 0);
  for (const call of [p.db.from("strikes").select("id"), p.db.from("appeals").select("id"), p.db.from("invites").select("code"), visitor().rpc("my_standing"), visitor().rpc("invite_works", { p_code: "x" })])
    assert.ok((await call).error);
});
test("a banned person can appeal; someone else decides; accepting undoes the strike and its ban", async () => {
  const p = await person("app");
  ok(await see(p.id, film));
  ok(await admin.rpc("save_review", { p_user: p.id, p_type: "movie", p_tmdb_id: film, p_season: null, p_body: "This is what I wrote", p_spoiler: false, p_hold_reason: null }));
  const review = ok(await admin.from("reviews").select("id").eq("user_id", p.id).single()).id;
  ok(await strike(mod, "app"));
  ok(await strike(mod, "app", `review:${review}`));
  const second = (await standing(p)).find((s) => s.number === 2);
  assert.equal(second.evidence, "This is what I wrote");
  const appeal = (by, id = second.id) => by.db.rpc("make_appeal", { p_type: "strike", p_id: id, p_body: "It was a line from the film" });
  await fails(appeal(mod2), "not_found"); // not theirs
  ok(await appeal(p));
  await fails(appeal(p), "already_appealed");
  const waiting = async (by) => ok(await by.db.rpc("mod_appeals")).find((a) => a.username === handle("app"));
  assert.equal((await waiting(mod)).can_decide, false);
  const { id, can_decide } = await waiting(mod2);
  assert.equal(can_decide, true);
  const decide = (by) => by.db.rpc("decide_appeal", { p_id: id, p_overturn: true, p_reply: "Fair enough" });
  await fails(decide(mod), "own_decision");
  ok(await decide(mod2));
  await fails(decide(boss), "not_found"); // already answered
  assert.equal((await notices(p)).banned, false);
  const after = (await standing(p)).find((s) => s.id === second.id);
  assert.deepEqual([after.undone, after.appeal, after.reply], [true, "overturned", "Fair enough"]);
  ok(await see(p.id, film));
});
test("a removed review can be appealed and comes back", async () => {
  const p = await person("rev");
  ok(await see(p.id, film));
  ok(await admin.rpc("save_review", { p_user: p.id, p_type: "movie", p_tmdb_id: film, p_season: null, p_body: "Perfectly fine words", p_spoiler: false, p_hold_reason: null }));
  const { id } = ok(await admin.from("reviews").select("id").eq("user_id", p.id).single());
  ok(await mod.db.rpc("mod_decide", { p_review: id, p_action: "remove" }));
  ok(await p.db.rpc("make_appeal", { p_type: "review", p_id: id, p_body: "Nothing wrong with it" }));
  const a = ok(await mod.db.rpc("mod_appeals")).find((x) => x.username === handle("rev"));
  assert.deepEqual([a.judge, a.can_decide], [handle("bmod"), false]);
  ok(await mod2.db.rpc("decide_appeal", { p_id: a.id, p_overturn: true, p_reply: "" }));
  assert.equal(ok(await admin.from("reviews").select("status").eq("id", id).single()).status, "visible");
});
test("the log names staff and leaves out people's words", async () => {
  const rows = ok(await mod.db.rpc("mod_log", { p_before: null }));
  assert.ok(rows.some((r) => r.actor === handle("bmod") && r.target_table === "strikes"));
  assert.ok(!JSON.stringify(rows).match(/Perfectly fine words|"evidence"|"code"/));
});
test("invite only: no code, no account; one use means one person", async () => {
  await fails(mod.db.rpc("create_invite", { p_note: "x", p_uses: 1 }), "blocked");
  const code = ok(await chief.db.rpc("create_invite", { p_note: "Friends", p_uses: 1 }));
  assert.equal(ok(await admin.rpc("invite_works", { p_code: code.toLowerCase() })), true);
  const join = (n, invite) => `do $$ begin insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), '${n}_${tag}@example.com', '{"adult_confirmed":"true","username":"${n}_${tag}","invite":"${invite}"}'); raise notice 'in'; exception when raise_exception then null; end $$; select count(*) from public.profiles where username = '${n}_${tag}'`;
  assert.deepEqual(inTransaction(`update public.moderation_settings set invite_only = true; ${join("no", "WRONG")}; ${join("yes", code)}; ${join("late", code)}; select uses from public.invites where code = '${code}'`), ["0", "1", "0", "1"]);
  const { id } = ok(await chief.db.rpc("list_invites")).find((i) => i.code === code);
  ok(await chief.db.rpc("revoke_invite", { p_id: id }));
  assert.equal(ok(await admin.rpc("invite_works", { p_code: code })), false);
});
test("at most two featured titles, chosen by admins", async () => {
  await fails(mod.db.rpc("feature_title", { p_type: "movie", p_tmdb_id: film, p_on: true }), "blocked");
  const as = `select set_config('request.jwt.claims', '{"sub":"${chief.id}"}', true)`;
  const add = (n) => `select public.ensure_title('movie', ${film + n}, 'F${n}', null, 2026); do $$ begin perform public.feature_title('movie', ${film + n}, true); exception when raise_exception then null; end $$`;
  const out = inTransaction(`delete from public.featured_titles; ${as}; ${[1, 2, 3].map(add).join("; ")}; select string_agg(title, ',') from public.featured()`);
  assert.equal(out.at(-1), "F1,F2");
});
test("the dashboard counts rooms that filled by themselves", async () => {
  const film2 = film + 50;
  ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: film2, p_name: "F", p_poster: null, p_year: 2026 }));
  const id = ok(await boss.db.rpc("open_room", { p_type: "movie", p_tmdb_id: film2, p_season: null, p_episode: null }));
  assert.equal(ok(await admin.from("rooms").select("opened_by").eq("id", id).single()).opened_by, boss.id);
  assert.ok(ok(await mod.db.rpc("mod_overview").single()).opened_by_staff >= 1);
});
