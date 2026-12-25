// Rooms for what you've seen.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ok, person, visitor } from "./helpers.mjs";

const BASE = 910_000_000 + Math.floor(Math.random() * 80_000_000);
const spot = (n) => ({ p_type: "movie", p_tmdb_id: BASE + n, p_season: null, p_episode: null });
const see = (p, n) => admin.rpc("mark_seen", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + n, p_name: `Mine ${n}`, p_poster: null, p_year: 2020, p_season: null, p_episodes: null }).then(ok);
const mine = async (p) => ok(await p.db.rpc("my_rooms")).map((r) => [r.tmdb_id - BASE, r.state, r.asks]);
let boss, a, b;
before(async () => {
  [boss, a, b] = await Promise.all([person("mrboss"), person("mra"), person("mrb")]);
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
});

test("open ones first, then the ones closest to opening, and only for what you've seen", async () => {
  for (const n of [1, 2, 3, 4]) await see(b, n);
  for (const n of [1, 2, 3]) await see(a, n);
  ok(await admin.rpc("ask_for_room", { p_user: b.id, ...spot(1) }));
  ok(await admin.rpc("ask_for_room", { p_user: b.id, ...spot(4) }));
  ok(await boss.db.rpc("open_room", spot(2)));
  assert.deepEqual(await mine(a), [[2, "open", 0], [1, "gathering", 1]]); // 3 has no room, and 4 isn't theirs
  assert.deepEqual(await mine(b), [[2, "open", 0]]); // already asked for the others
  ok(await admin.rpc("ask_for_room", { p_user: a.id, ...spot(1) }));
  assert.deepEqual(await mine(a), [[2, "open", 0]]);
  const { room_id } = ok(await admin.rpc("ask_for_room", { p_user: a.id, ...spot(3) }).single());
  assert.ok(room_id);
  ok(await boss.db.rpc("mod_room", { p_room: ok(await a.db.rpc("my_rooms"))[0].id, p_action: "close" }));
  assert.deepEqual(await mine(a), []);
  assert.ok((await visitor().rpc("my_rooms")).error);
});
