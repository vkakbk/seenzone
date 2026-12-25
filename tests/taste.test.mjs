// Comparing two people's ratings, once both have agreed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const BASE = 610_000_000 + Math.floor(Math.random() * 80_000_000);
const nameOf = async (p) => ok(await admin.from("profiles").select("username").eq("id", p.id).single()).username;
const follow = (a, b, on = true) => admin.rpc("set_follow", { p_user: a.id, p_username: b.name, p_on: on }).then(ok);
const ask = (a, b) => admin.rpc("ask_taste", { p_user: a.id, p_username: b.name });
const taste = async (a, b) => ok(await a.db.rpc("taste_with", { p_username: b.name }));
const kinds = async (a) => ok(await a.db.rpc("my_bell")).map((n) => n.kind);
const rate = async (p, n, value) => {
  ok(await admin.rpc("mark_seen", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + n, p_name: `Rated ${n}`, p_poster: null, p_year: 2020, p_season: null, p_episodes: null }));
  ok(await admin.rpc("rate", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + n, p_season: null, p_value: value }));
};

test("both agree first, then a percentage from five titles up, and it ends for both", async () => {
  const [a, b, c] = await Promise.all([person("tsa"), person("tsb"), person("tsc")]);
  for (const p of [a, b, c]) p.name = await nameOf(p);
  await fails(ask(a, b), "not_mutual");
  await follow(a, b); await follow(b, a);
  for (const [n, x, y] of [[1, 9, 9], [2, 8, 10], [3, 10, 1], [4, 5, 5]]) { await rate(a, n, x); await rate(b, n, y); }
  await rate(a, 6, 3); // only one of them rated this
  ok(await ask(a, b)); ok(await ask(a, b)); // asking twice isn't agreeing
  assert.equal(await taste(a, b), null); assert.equal(await taste(b, a), null);
  assert.equal((await kinds(b)).filter((k) => k === "taste_ask").length, 1);
  assert.equal(ok(await b.db.rpc("how_we_stand", { p_username: a.name }))[0].taste, "asks_me");
  assert.deepEqual(ok(await a.db.rpc("my_tastes")).map((t) => [t.username, t.state, t.percent]), [[b.name, "asked", null]]);
  ok(await ask(b, a));
  assert.ok((await kinds(a)).includes("taste_yes")); assert.equal((await kinds(b)).includes("taste_ask"), false);
  // Four isn't enough to say anything, and which four isn't shown
  assert.deepEqual(await taste(a, b), { rated: 4, apart: null, percent: null, love: [], differ: [] });
  await rate(a, 5, 6); await rate(b, 5, 6);
  const mine = await taste(a, b), theirs = await taste(b, a);
  assert.deepEqual([mine.rated, Number(mine.apart), mine.percent, theirs.percent], [5, 2.2, 76, 76]); // 0 2 9 0 0
  assert.deepEqual(mine.love.map((t) => [t.name, t.mine, t.theirs]), [["Rated 1", 9, 9], ["Rated 2", 8, 10]]);
  assert.deepEqual(theirs.differ.map((t) => [t.name, t.mine, t.theirs]), [["Rated 3", 1, 10], ["Rated 2", 10, 8]]);
  assert.ok(!JSON.stringify(theirs).includes("Rated 6"));
  assert.equal(ok(await a.db.rpc("my_data")).comparing_taste[0].with, b.name);
  // Picking together is a separate yes
  assert.equal(ok(await a.db.rpc("how_we_stand", { p_username: b.name }))[0].together, null);
  // Nobody else
  assert.equal(await taste(c, a), null);
  for (const [fn, args] of [["taste_with", { p_username: a.name }], ["end_taste", { p_username: a.name }], ["my_tastes", {}]]) assert.ok((await visitor().rpc(fn, args)).error);
  assert.ok((await c.db.rpc("ask_taste", { p_user: a.id, p_username: b.name })).error);
  assert.ok((await c.db.from("taste_pairs").select("*")).error);
  ok(await c.db.rpc("end_taste", { p_username: a.name }));
  assert.equal((await taste(a, b)).percent, 76);
  ok(await b.db.rpc("end_taste", { p_username: a.name }));
  assert.equal(await taste(a, b), null);
  // Unfollowing and blocking end it too
  ok(await ask(a, b)); ok(await ask(b, a)); await follow(b, a, false);
  assert.equal(await taste(a, b), null);
  await follow(b, a); ok(await ask(a, b)); ok(await ask(b, a)); ok(await a.db.rpc("block_person", { p_username: b.name }));
  assert.equal(await taste(b, a), null);
});
