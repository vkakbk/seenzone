// Following actors and directors.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const ID = 1_100_000_000 + Math.floor(Math.random() * 80_000_000);
const sql = (q) => { const r = spawnSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq"], { input: q, encoding: "utf8", windowsHide: true }); assert.equal(r.stderr, ""); };
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const work = (n, date) => ({ type: "movie", id: ID + n, name: `Work ${n}`, poster: null, date });
const star = (works, x) => ({ id: ID, name: "Asha Rao", photo: "/a.jpg", works, ...x });
const follow = (p, s, on = true) => admin.rpc("follow_star", { p_user: p.id, p_star: s, p_on: on });
const again = (s) => admin.rpc("refresh_star", { p_star: s }).then(ok);
const bell = async (p) => ok(await p.db.rpc("my_bell")).map((n) => [n.kind, n.who, n.title, n.room_id - ID, n.words]).sort();

test("old news stays quiet; a new title rings once, and again when it's out", async () => {
  const [a, b] = await Promise.all([person("sta"), person("stb")]);
  ok(await follow(a, star([work(1, day(-5)), work(2, day(40)), work(3, null)])));
  assert.deepEqual(await bell(a), []);
  assert.deepEqual(ok(await a.db.rpc("my_stars")).map((s) => [s.name, s.coming.map((w) => w.name)]), [["Asha Rao", ["Work 2", "Work 3"]]]);
  assert.deepEqual([ok(await a.db.rpc("follows_star", { p_id: ID })), ok(await b.db.rpc("follows_star", { p_id: ID }))], [true, false]);
  // Next day: 4 was announced, 5 came out without warning
  const next = [work(1, day(-5)), work(2, day(40)), work(3, null), work(4, day(300)), work(5, day(-1))];
  await again(star(next)); await again(star(next));
  assert.deepEqual(await bell(a), [["star_new", "Asha Rao", "Work 4", 4, "movie"], ["star_out", "Asha Rao", "Work 5", 5, "movie"]]);
  // Someone who follows later doesn't get the earlier ones
  ok(await follow(b, star(next)));
  assert.deepEqual(await bell(b), []);
  // 2 comes out; TMDB leaves 4 out for a day and brings it back
  await again(star([work(2, day(0)), work(3, null)]));
  await again(star([work(2, day(0)), work(3, null), work(4, day(300))]));
  assert.deepEqual(await bell(b), [["star_out", "Asha Rao", "Work 2", 2, "movie"]]);
  assert.equal((await bell(a)).filter(([k]) => k === "star_new").length, 1);
  assert.equal(ok(await a.db.rpc("my_data")).actors_and_directors_you_follow[0].name, "Asha Rao");
  // One announcement of fifty things is five notices
  await again(star(Array.from({ length: 50 }, (_, i) => work(10 + i, day(500)))));
  assert.equal((await bell(b)).filter(([k]) => k === "star_new").length, 5);
  // Stopping takes its notices with it
  ok(await follow(a, { id: ID }, false));
  assert.deepEqual([await bell(a), ok(await a.db.rpc("my_stars"))], [[], []]);
});

test("each is checked once a day, dropped when nobody follows, and only through the site", async () => {
  const p = await person("stc"), mine = { ...star([]), id: ID + 500 }, nobody = { ...star([]), id: ID + 501 };
  ok(await follow(p, mine)); ok(await follow(p, nobody)); ok(await follow(p, nobody, false));
  const stale = async () => ok(await admin.rpc("stale_stars", { p_limit: 100 })).filter((id) => id >= ID + 500 && id <= ID + 501);
  assert.deepEqual(await stale(), []);
  sql(`update public.stars set checked_at = now() - interval '25 hours' where id in (${ID + 500}, ${ID + 501});`);
  assert.deepEqual(await stale(), [ID + 500]); assert.deepEqual(await stale(), []);
  assert.equal(ok(await admin.from("stars").select("id").eq("id", ID + 501)).length, 0);
  await again({ id: ID + 500, gone: true });
  assert.deepEqual(ok(await p.db.rpc("my_stars")).map((s) => [s.name, s.photo]), [["Asha Rao", null]]);
  await again({ ...star([]), id: ID + 777 }); // nobody follows them, so nothing is kept
  assert.equal(ok(await admin.from("stars").select("id").eq("id", ID + 777)).length, 0);
  sql(`insert into public.stars (id, name) select ${ID + 1000} + n, 'S' from generate_series(1, 199) n; insert into public.star_follows (user_id, star_id) select '${p.id}', ${ID + 1000} + n from generate_series(1, 199) n;`);
  await fails(follow(p, { ...star([]), id: ID + 502 }), "stars_full");
  for (const who of [visitor(), p.db]) for (const [fn, args] of [["follow_star", { p_user: p.id, p_star: mine, p_on: true }], ["stale_stars", { p_limit: 1 }], ["refresh_star", { p_star: mine }]]) assert.ok((await who.rpc(fn, args)).error);
  for (const t of ["stars", "star_follows", "star_works"]) assert.ok((await p.db.from(t).select("*")).error);
  assert.ok((await visitor().rpc("my_stars")).error);
  sql(`delete from public.stars where id between ${ID} and ${ID + 2000};`);
});
