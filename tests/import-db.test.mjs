import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const BASE = 810_000_000 + Math.floor(Math.random() * 80_000_000);
const item = (n, x) => ({ type: "movie", id: BASE + n, name: `Import ${n}`, poster: null, year: 2020, want: false, seen_on: null, rating: null, season: null, episode: null, ...x });
const bring = (p, items) => admin.rpc("import_titles", { p_user: p.id, p_items: items }).single();

test("import adds what's new and leaves what's there alone", async () => {
  const a = await person("ia");
  const mine = item(1);
  ok(await admin.rpc("mark_seen", { p_user: a.id, p_type: "movie", p_tmdb_id: mine.id, p_name: mine.name, p_poster: null, p_year: 2020, p_season: null, p_episodes: null }));
  ok(await admin.rpc("rate", { p_user: a.id, p_type: "movie", p_tmdb_id: mine.id, p_season: null, p_value: 3 }));
  const items = [item(1, { rating: 9, seen_on: "2001-01-01" }), item(2, { rating: 8, seen_on: "2019-06-07" }), item(2, { rating: 8 }), item(3, { seen_on: "2999-01-01" }), item(4, { want: true }), item(2, { want: true }), item(5, { rating: 99 }),
    item(6, { type: "tv", season: 1, episode: 2, rating: 7 })];
  assert.deepEqual(ok(await bring(a, items)), { seen: 4, rated: 1, wanted: 1 });
  assert.deepEqual(ok(await bring(a, items)), { seen: 0, rated: 0, wanted: 0 });
  const rows = ok(await admin.from("ratings").select("value, titles(tmdb_id)").eq("user_id", a.id));
  assert.deepEqual(rows.map((r) => [r.titles.tmdb_id - BASE, r.value]).sort(), [[1, 3], [2, 8]]);
  const seen = ok(await admin.from("seen").select("seen_at, season_number, episode_number, titles(tmdb_id)").eq("user_id", a.id));
  const at = (n) => seen.find((s) => s.titles.tmdb_id === BASE + n);
  assert.match(at(2).seen_at, /^2019-06-07/);
  assert.ok(new Date(at(3).seen_at) <= new Date());
  assert.deepEqual([at(6).season_number, at(6).episode_number], [1, 2]);
  assert.ok((await a.db.rpc("import_titles", { p_user: a.id, p_items: [] })).error);
  await fails(bring(a, Array.from({ length: 201 }, (_, i) => item(i))), "too_many");
});

test("likes come from favourites and high ratings, and turning one down sticks", async () => {
  const a = await person("ib"), b = await person("ic");
  ok(await bring(a, [item(11, { rating: 10 }), item(12, { rating: 8 }), item(13, { rating: 7 })]));
  const likes = ok(await a.db.rpc("my_likes", { p_limit: 10 }));
  assert.deepEqual(likes.map((l) => [l.tmdb_id - BASE, l.weight]), [[11, 3], [12, 1]]);
  assert.deepEqual(ok(await b.db.rpc("my_likes", { p_limit: 10 })), []);
  const skip = (id) => admin.rpc("skip_title", { p_user: a.id, p_type: "movie", p_tmdb_id: id });
  ok(await skip(BASE + 13)); ok(await skip(BASE + 13));
  await fails(skip(BASE + 9999), "not_found");
  assert.deepEqual(ok(await a.db.rpc("my_skips")).map((s) => s.tmdb_id - BASE), [13]);
  assert.deepEqual(ok(await b.db.rpc("my_skips")), []);
  assert.equal(ok(await a.db.rpc("my_data")).suggestions_turned_down.length, 1);
  assert.ok((await visitor().rpc("my_skips")).error);
  ok(await admin.rpc("delete_account", { p_user: a.id, p_username: ok(await admin.from("profiles").select("username").eq("id", a.id).single()).username }));
  assert.equal(ok(await admin.from("not_for_me").select("user_id").eq("user_id", a.id)).length, 0);
});
