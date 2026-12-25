import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const BASE = 900_000_000 + Math.floor(Math.random() * 40_000_000);
const today = new Date().toISOString().slice(0, 10), near = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const mark = (p, n, x = {}) => admin.rpc("mark_seen", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + n, p_name: `Dated ${n}`, p_poster: null, p_year: 2020, p_season: null, p_episodes: null, ...x });
const change = (p, n, what, day, season = null) => admin.rpc("change_dates", { p_user: p.id, p_type: season === null ? "movie" : "tv", p_tmdb_id: BASE + n, p_season: season, p_what: what, p_day: day });
const dates = async (db, n, season = null) => ok(await db.rpc("my_dates", { p_type: season === null ? "movie" : "tv", p_tmdb_id: BASE + n, p_season: season }));

test("a film: today at first, then any day, more than once, and gone when unmarked", async () => {
  const a = await person("da"), b = await person("db");
  ok(await mark(a, 1)); ok(await mark(b, 1, { p_day: "1999-01-01" })); ok(await mark(b, 2, { p_day: near(1) }));
  assert.equal((await dates(a.db, 1)).from, today);
  assert.equal((await dates(b.db, 1)).from, today); // a clock can be a day out, not years
  assert.equal((await dates(b.db, 2)).from, near(1));
  await fails(change(a, 1, "again", today), "same_day");
  ok(await change(a, 1, "again", "2020-02-02")); ok(await change(a, 1, "again", "2021-03-03"));
  assert.deepEqual((await dates(a.db, 1)).again, ["2021-03-03", "2020-02-02"]);
  assert.deepEqual((await dates(b.db, 1)).again, []);
  ok(await change(a, 1, "set", "2020-02-02")); // no day counts twice
  assert.deepEqual(await dates(a.db, 1), { items: 1, undated: 0, from: "2020-02-02", to: "2020-02-02", again: ["2021-03-03"] });
  await fails(change(a, 1, "set", near(3)), "bad_day"); await fails(change(a, 1, "set", "1850-01-01"), "bad_day"); await fails(change(a, 1, "again", null), "bad_day"); await fails(change(a, 9, "set", today), "not_seen");
  assert.ok((await a.db.rpc("change_dates", { p_user: b.id, p_type: "movie", p_tmdb_id: BASE + 1, p_season: null, p_what: "set", p_day: null })).error);
  assert.ok((await a.db.from("rewatches").select("*")).error);
  assert.ok((await visitor().rpc("my_diary", { p_month: today })).error);

  const month = async (db, m) => ok(await db.rpc("my_diary", { p_month: m }));
  const march = await month(a.db, "2021-03-20");
  assert.deepEqual([march.first, march.rows.map((r) => [r.day, r.again])], ["2020-02-02", [["2021-03-03", true]]]);
  assert.deepEqual((await month(b.db, "2021-03-20")).rows, []);
  assert.deepEqual(ok(await a.db.rpc("my_years")), [{ year: 2021, titles: 1 }, { year: 2020, titles: 1 }]);
  assert.deepEqual(ok(await a.db.rpc("my_year", { p_year: 2021 })).rows.map((r) => [r.times, r.again]), [[1, 1]]);
  assert.deepEqual(ok(await a.db.rpc("my_data")).watched_on.map((w) => [w.day, w.again]), [["2020-02-02", ["2021-03-03"]]]);

  ok(await change(a, 1, "set", null));
  assert.deepEqual([(await month(a.db, "2021-03-20")).undated, (await dates(a.db, 1)).undated], [1, 1]);
  ok(await a.db.from("seen").delete().eq("user_id", a.id));
  assert.deepEqual((await month(a.db, "2021-03-20")).rows, []);
});

test("a season: one line a day, with every episode marked", async () => {
  const a = await person("dc"), tv = (episodes, season) => mark(a, 5, { p_type: "tv", p_season: season, p_episodes: episodes });
  ok(await tv([1, 2, 3], 1)); ok(await tv([1], 2));
  ok(await change(a, 5, "set", "2022-05-06", 1)); ok(await change(a, 5, "again", "2022-05-30", 1));
  assert.deepEqual([(await dates(a.db, 5, 1)).items, (await dates(a.db, 5, 2)).from], [3, today]);
  assert.deepEqual(ok(await a.db.rpc("my_diary", { p_month: "2022-05-01" })).rows.map((r) => [r.day, r.season, r.episodes, r.again]), [["2022-05-30", 1, [1, 2, 3], true], ["2022-05-06", 1, [1, 2, 3], false]]);
});

test("an import brings every day it was watched, and only for new titles", async () => {
  const a = await person("dd"), item = { type: "movie", id: BASE + 7, name: "Dated 7", poster: null, year: 2020, want: false, seen_on: "2019-01-01", rating: null, season: null, episode: null, again: ["2020-01-01", "2019-01-01", "2999-01-01", "2020-01-01"] };
  const bring = () => admin.rpc("import_titles", { p_user: a.id, p_items: [item, { ...item, id: BASE + 8, seen_on: null, again: null }] }).single();
  assert.equal(ok(await bring()).seen, 2);
  assert.deepEqual(await dates(a.db, 7), { items: 1, undated: 0, from: "2019-01-01", to: "2019-01-01", again: ["2020-01-01"] });
  assert.equal((await dates(a.db, 8)).undated, 1);
  ok(await change(a, 7, "remove", "2020-01-01"));
  ok(await bring());
  assert.deepEqual((await dates(a.db, 7)).again, []);
  ok(await admin.rpc("delete_account", { p_user: a.id, p_username: ok(await admin.from("profiles").select("username").eq("id", a.id).single()).username }));
  assert.equal(ok(await admin.from("seen").select("id").eq("user_id", a.id)).length, 0);
});
