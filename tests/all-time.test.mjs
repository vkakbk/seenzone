// All-time stats: added up in the database, from your own list only.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ok, person, visitor } from "./helpers.mjs";

const BASE = 600_000_000 + Math.floor(Math.random() * 90_000_000), P = 10_000;
const who = (n) => ({ id: P + n, name: `Person ${n}`, photo: null });
const item = (n, more = {}) => ({ type: "movie", id: BASE + n, name: `Film ${n}`, poster: null, year: 1990 + n * 5, want: false, seen_on: null, rating: null, season: null, episode: null, ...more });
let a, b;
const stats = async (p) => ok(await p.db.rpc("my_all_time"));

before(async () => {
  [a, b] = await Promise.all([person("alla"), person("allb")]);
  ok(await admin.rpc("import_titles", { p_user: a.id, p_items: [
    item(1, { rating: 8, seen_on: "2020-01-01" }), item(2, { rating: 10 }), item(3, { year: null }),
    item(9, { type: "tv", season: 1, episode: 1, year: 2011 }), item(9, { type: "tv", season: 1, episode: 2, year: 2011 })] }));
  ok(await admin.rpc("import_titles", { p_user: b.id, p_items: [item(1, { rating: 1 })] }));
});

test("counts what has a date and what hasn't, and says what still has to be looked up", async () => {
  const s = await stats(a);
  assert.deepEqual([s.films, s.shows, s.episodes, s.again, s.minutes, s.average, s.left, s.ask.length], [3, 1, 2, 0, 0, 9, 4, 4]);
  assert.deepEqual(s.spread, [0, 0, 0, 0, 0, 0, 0, 1, 0, 1]);
  assert.deepEqual(s.decades, [{ name: 1990, count: 1 }, { name: 2000, count: 1 }, { name: 2010, count: 1 }]);
  assert.deepEqual([s.directors, s.leads, s.countries, s.kinds], [[], [], [], []]);
});

test("people, countries and hours once they're known", async () => {
  ok(await admin.rpc("change_dates", { p_user: a.id, p_type: "movie", p_tmdb_id: BASE + 1, p_season: null, p_what: "again", p_day: "2021-01-01" }));
  ok(await admin.rpc("save_facts", { p_facts: [
    { type: "movie", id: BASE + 1, minutes: 100, kinds: ["Drama"], makers: ["Person 1"], countries: ["IN", "US"], directors: [who(1), who(2)], leads: [who(3), who(4)] },
    { type: "movie", id: BASE + 2, minutes: 60, kinds: ["Drama", "Crime"], makers: ["Person 1"], countries: ["IN"], directors: [who(1)], leads: [who(3)] },
    { type: "movie", id: BASE + 3, minutes: null, kinds: [], makers: [], countries: [], directors: [], leads: [] },
    { type: "tv", id: BASE + 9, minutes: 30, kinds: ["Crime"], makers: ["Person 1"], countries: ["KR"], directors: [], leads: [who(3), who(4)] }] }));
  const s = await stats(a);
  assert.equal(s.minutes, 100 * 2 + 60 + 30 * 2);
  assert.deepEqual([s.again, s.left, s.ask], [1, 0, []]);
  assert.deepEqual(s.countries.map((c) => [c.name, c.count]), [["IN", 2], ["KR", 1], ["US", 1]]);
  assert.deepEqual(s.kinds.map((k) => [k.name, k.count]), [["Crime", 2], ["Drama", 2]]);
  assert.deepEqual(s.directors, [{ ...who(1), count: 2, rating: 9 }]); // one film isn't a favourite
  assert.deepEqual(s.leads.map((l) => [l.name, l.count, l.rating]), [["Person 3", 3, 9], ["Person 4", 2, 8]]);
});

test("nobody else's list or ratings get in, and visitors get nothing", async () => {
  const s = await stats(b);
  assert.deepEqual([s.films, s.average, s.minutes, s.directors], [1, 1, 100, []]);
  assert.ok((await visitor().rpc("my_all_time")).error);
});
