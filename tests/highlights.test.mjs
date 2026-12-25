// What stays on a title's page after its room goes quiet.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const FILM = 910_000_000 + Math.floor(Math.random() * 80_000_000), spot = { p_type: "movie", p_tmdb_id: FILM, p_season: null };
const see = (p) => admin.rpc("mark_seen", { p_user: p.id, p_type: "movie", p_tmdb_id: FILM, p_name: "Quiet one", p_poster: null, p_year: 2020, p_season: null, p_episodes: null }).then(ok);
const read = async (p) => ok(await p.db.rpc("room_highlights", spot)).map((m) => m.body);
let boss, a, b, c, d;
before(async () => {
  [boss, a, b, c, d] = await Promise.all(["hboss", "ha", "hb", "hc", "hd"].map((n) => person(n)));
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
  await Promise.all([a, b, c].map(see));
});

test("the best-liked messages show once the room is quiet, to members only", async () => {
  const room = ok(await boss.db.rpc("open_room", { ...spot, p_episode: null }));
  const say = async (p, body, extra = {}) => { const r = await admin.rpc("post_message", { p_user: p.id, p_room: room, p_body: body, p_hold_reason: null, ...extra }).single(); if (r.error?.message !== "slow_mode") return ok(r).id; await new Promise((f) => setTimeout(f, 2100)); return say(p, body, extra); };
  const like = (p, m, e = "🔥") => admin.rpc("react", { p_user: p.id, p_message: m, p_emoji: e, p_on: true }).then(ok);
  const best = await say(a, "best"), good = await say(b, "good"), own = await say(c, "only my own");
  for (const p of [b, c]) await like(p, best);
  await like(b, best, "😂");
  for (const p of [a, c]) await like(p, good);
  for (const p of [c, a]) await like(p, own); // one of the two is its author
  assert.deepEqual(await read(a), []); // still open
  ok(await boss.db.rpc("mod_room", { p_room: room, p_action: "lock" }));
  assert.deepEqual(await read(a), ["good", "best"]);
  assert.deepEqual(ok(await d.db.rpc("room_highlights", spot)).map((m) => [m.seen, m.mine]), [[false, false], [false, false]]);
  assert.ok((await visitor().rpc("room_highlights", spot)).error);
  ok(await d.db.rpc("block_person", { p_username: ok(await admin.from("profiles").select("username").eq("id", b.id).single()).username }));
  assert.deepEqual(await read(d), ["best"]);
  await fails(b.db.rpc("hide_highlight", { p_message: best }), "not_found");
  ok(await a.db.rpc("hide_highlight", { p_message: best }));
  assert.deepEqual(await read(a), ["good"]);
  ok(await boss.db.rpc("mod_message", { p_message: good, p_action: "remove" }));
  assert.deepEqual(await read(a), []);
  assert.ok(own);
});
