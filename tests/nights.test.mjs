// Room nights: planning, saying you're coming, opening the room, and reminders.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const BASE = 910_000_000 + Math.floor(Math.random() * 80_000_000);
const sql = (q) => { const r = spawnSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq"], { input: q, encoding: "utf8", windowsHide: true }); assert.equal(r.stderr, ""); };
const spot = (n) => ({ p_type: "movie", p_tmdb_id: BASE + n, p_season: null, p_episode: null });
const see = (p, n) => admin.rpc("mark_seen", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + n, p_name: `Night ${n}`, p_poster: null, p_year: 2020, p_season: null, p_episodes: null }).then(ok);
const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const plan = (p, n, at) => admin.rpc("plan_night", { p_user: p.id, ...spot(n), p_at: at });
const come = (p, night, on = true) => admin.rpc("join_night", { p_user: p.id, p_night: night, p_on: on });
const nights = async (p, n) => ok(await p.db.rpc("list_nights", { p_type: "movie", p_tmdb_id: BASE + n, p_season: null }));
const bell = async (p) => ok(await p.db.rpc("my_bell")).filter((x) => x.kind.startsWith("night"));
const startNow = (night, ago = "1 minute") => sql(`update public.nights set starts_at = now() - interval '${ago}' where id = ${night};`);
let boss, a, b, crowd;
before(async () => {
  [boss, a, b, ...crowd] = await Promise.all(["nboss", "na", "nb", "n1", "n2", "n3"].map((n) => person(n)));
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
});

test("planning: only if you've seen it, at a sensible time, and not on top of another", async () => {
  await fails(plan(a, 1, inHours(5)), "not_seen");
  await see(a, 1); await see(b, 1);
  for (const at of [inHours(0.2), inHours(-3), inHours(24 * 40), null]) await fails(plan(a, 1, at), "bad_time");
  const id = ok(await plan(a, 1, inHours(5)));
  await fails(plan(b, 1, inHours(7)), "night_clash");
  ok(await plan(b, 1, inHours(9))); ok(await plan(b, 1, inHours(14)));
  await fails(plan(a, 1, inHours(20)), "nights_full");
  assert.deepEqual((await nights(b, 1)).map((n) => [n.going, n.coming, n.planner]), [[1, false, false], [1, true, true], [1, true, true]]);
  assert.equal(ok(await visitor().rpc("list_nights")).filter((n) => n.id === id)[0].coming, false); // anyone can see what's on
  for (const who of [visitor(), b.db]) for (const [f, x] of [["plan_night", { p_user: a.id, ...spot(1), p_at: inHours(30) }], ["join_night", { p_user: a.id, p_night: id, p_on: false }]]) assert.ok((await who.rpc(f, x)).error);
  assert.ok((await b.db.from("night_going").select("*")).error); // who's coming stays private
  await fails(b.db.rpc("call_off_night", { p_night: id }), "blocked");
  assert.equal(ok(await a.db.rpc("my_data")).room_nights.length, 1);
});
test("with enough people coming, the room opens for the night, stays open, and everyone is reminded", async () => {
  await see(a, 2); await see(crowd[0], 2);
  ok(await admin.rpc("ask_for_room", { p_user: crowd[0].id, ...spot(2) }));
  const id = ok(await plan(a, 2, inHours(3)));
  assert.deepEqual((await bell(crowd[0])).map((x) => [x.kind, x.unread]), [["night_new", true]]); // they'd asked for the room
  assert.deepEqual(await bell(a), []);
  const [{ room_id: room }] = await nights(a, 2);
  for (const p of [b, crowd[0], crowd[1]]) ok(await come(p, id));
  ok(await come(b, id)); // twice counts once
  startNow(id);
  assert.equal((await nights(a, 2))[0].state, "gathering"); // four of five
  assert.deepEqual((await bell(b)).map((x) => [x.kind, x.unread, x.room_id]), [["night", true, room]]);
  assert.equal(ok(await a.db.rpc("room_info", { p_room: room })).length, 0);
  ok(await come(crowd[2], id));
  assert.equal((await nights(a, 2))[0].state, "open");
  assert.ok(ok(await visitor().rpc("open_rooms")).some((r) => r.id === room));
  // The first one in makes it real. Someone who hasn't seen it still gets the spoiler warning.
  const seenB = ok(await b.db.rpc("room_info", { p_room: room }))[0];
  assert.deepEqual([seenB.state, seenB.can_read], ["open", false]);
  assert.equal(ok(await admin.from("rooms").select("status").eq("id", room).single()).status, "open");
  assert.equal(ok(await a.db.rpc("room_info", { p_room: room }))[0].can_read, true);
  assert.equal((await bell(a))[0].unread, false); // being there is being reminded
  ok(await admin.rpc("post_message", { p_user: a.id, p_room: room, p_body: "here we go", p_hold_reason: null }));
  ok(await b.db.rpc("read_bell", { p_until: new Date().toISOString() }));
  assert.equal((await bell(b))[0].unread, false);
  startNow(id, "4 hours");
  assert.deepEqual(await nights(a, 2), []);
  assert.equal(ok(await a.db.rpc("room_info", { p_room: room }))[0].state, "open");
});
test("a quiet room wakes up for its night, and goes back if nobody walks in", async () => {
  await see(a, 3);
  const room = ok(await boss.db.rpc("open_room", spot(3)));
  sql(`update public.rooms set opened_at = now() - interval '9 days' where id = ${room};`);
  const id = ok(await plan(a, 3, inHours(3)));
  for (const p of [b, ...crowd]) ok(await come(p, id));
  const state = async () => ok(await visitor().rpc("room_states", { p_type: "movie", p_tmdb_id: BASE + 3, p_season: null }))[0].state;
  assert.equal(await state(), "quiet");
  startNow(id); assert.equal(await state(), "open");
  startNow(id, "4 hours"); assert.equal(await state(), "quiet");
  startNow(id); assert.equal(ok(await a.db.rpc("room_info", { p_room: room }))[0].state, "open");
  startNow(id, "4 hours"); assert.equal(await state(), "open");
  ok(await boss.db.rpc("mod_room", { p_room: room, p_action: "lock" }));
  startNow(id); assert.equal(await state(), "locked"); // a night never undoes a moderator
  await fails(plan(a, 3, inHours(5)), "room_closed");
});
test("changing your mind, calling it off, and leaving", async () => {
  await see(crowd[0], 4);
  const id = ok(await plan(crowd[0], 4, inHours(3)));
  ok(await come(b, id)); ok(await come(b, id, false)); ok(await come(a, id));
  assert.equal((await nights(b, 4))[0].going, 2);
  ok(await crowd[0].db.rpc("call_off_night", { p_night: id }));
  assert.deepEqual(await nights(b, 4), []);
  assert.deepEqual((await bell(a)).filter((x) => x.kind === "night_off").length, 1);
  assert.equal((await bell(crowd[0])).some((x) => x.kind === "night_off"), false);
  await fails(come(b, id), "not_found");
  // Whoever planned it leaves: it goes on if others are coming
  await see(crowd[1], 4);
  const next = ok(await plan(crowd[1], 4, inHours(6)));
  ok(await come(b, next));
  const { username } = ok(await admin.from("profiles").select("username").eq("id", crowd[1].id).single());
  ok(await admin.rpc("delete_account", { p_user: crowd[1].id, p_username: username }));
  assert.deepEqual((await nights(b, 4)).map((n) => [n.id, n.going, n.planner]), [[next, 1, false]]);
  ok(await boss.db.rpc("call_off_night", { p_night: next })); // staff can too
});
