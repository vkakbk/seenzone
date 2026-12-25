// Who a mention rings for.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ok, person, visitor } from "./helpers.mjs";

const FILM = 910_000_000 + Math.floor(Math.random() * 80_000_000);
const nameOf = async (p) => ok(await admin.from("profiles").select("username").eq("id", p.id).single()).username;
const see = (p) => admin.rpc("mark_seen", { p_user: p.id, p_type: "movie", p_tmdb_id: FILM, p_name: "Mentions", p_poster: null, p_year: 2020, p_season: null, p_episodes: null }).then(ok);
const bell = async (p) => ok(await p.db.rpc("my_bell")).filter((n) => ["mention", "reply"].includes(n.kind)).map((n) => `${n.kind}: ${n.words}`);
let boss, a, b, quiet, room, N;
const say = async (p, body, extra = {}) => { const r = await admin.rpc("post_message", { p_user: p.id, p_room: room, p_body: body, p_hold_reason: null, ...extra }).single(); if (r.error?.message !== "slow_mode") return ok(r).id; await new Promise((f) => setTimeout(f, 700)); return say(p, body, extra); };
before(async () => {
  [boss, a, b, quiet] = await Promise.all(["mboss", "ma", "mb", "mq"].map((n) => person(n)));
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
  await Promise.all([a, b, quiet].map(see));
  room = ok(await boss.db.rpc("open_room", { p_type: "movie", p_tmdb_id: FILM, p_season: null, p_episode: null }));
  N = { a: await nameOf(a), b: await nameOf(b), quiet: await nameOf(quiet) };
});

test("rings once, and only for people who've talked in the room", async () => {
  const first = await say(b, "hello all");
  await say(a, `@${N.b.toUpperCase()} and @${N.b} again, and @${N.quiet}, and x@${N.b}`);
  assert.deepEqual((await bell(b)).length, 1);
  assert.deepEqual(await bell(quiet), []); // there, but hasn't said anything
  await say(a, `@${N.b} yes`, { p_reply_to: first });
  assert.deepEqual((await bell(b)).map((x) => x.split(":")[0]).sort(), ["mention", "reply"]); // the reply rings once, not twice
  assert.deepEqual(ok(await a.db.rpc("room_names", { p_room: room })), [N.b]);
  assert.deepEqual(ok(await quiet.db.rpc("room_names", { p_room: room })), [N.a, N.b]);
  const outsider = await person("mo");
  assert.deepEqual(ok(await outsider.db.rpc("room_names", { p_room: room })), []); // hasn't been let in
  assert.ok((await visitor().rpc("room_names", { p_room: room })).error);
});
test("held messages ring when approved, removed ones stop, and blocking silences it", async () => {
  const held = await say(a, `rude @${N.b}`, { p_hold_reason: "Word" });
  assert.equal((await bell(b)).some((x) => x.includes("rude")), false);
  ok(await boss.db.rpc("mod_message", { p_message: held, p_action: "approve" }));
  assert.equal((await bell(b)).some((x) => x.includes("rude")), true);
  ok(await boss.db.rpc("mod_message", { p_message: held, p_action: "remove" }));
  assert.equal((await bell(b)).some((x) => x.includes("rude")), false);
  ok(await b.db.rpc("room_info", { p_room: room })); // walking in reads them
  assert.equal(ok(await b.db.rpc("bell_count")), 0);
  ok(await b.db.rpc("block_person", { p_username: N.a }));
  await say(a, `@${N.b} hey`);
  assert.equal(ok(await b.db.rpc("bell_count")), 0);
  assert.deepEqual(ok(await a.db.rpc("room_names", { p_room: room })), []);
});
