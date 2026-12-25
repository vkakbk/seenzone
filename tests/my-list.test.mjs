// Sorting and searching My list and "Want to watch".
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ok, person } from "./helpers.mjs";

const BASE = 700_000_000 + Math.floor(Math.random() * 90_000_000);
// number, name, year, day watched, rating
const FILMS = [[1, "The Zebra Café", 1999, "2024-03-01", 6], [2, "Arrival at Dawn: Part Two", 2016, "2026-01-05", 9], [3, "A Better Morning", 2005, null, null], [4, "100% Wolf_Pack", null, "2025-07-07", 9]];
let a, b;
const list = async (who, more = {}, fn = "my_seen") => ok(await who.db.rpc(fn, { p_limit: 48, p_offset: 0, ...more }));
const rate = (p_type, p_tmdb_id, p_season, p_value) => admin.rpc("rate", { p_user: a.id, p_type, p_tmdb_id, p_season, p_value });
const names = async (...args) => (await list(...args)).map((r) => r.name);

before(async () => {
  [a, b] = await Promise.all([person("lista"), person("listb")]);
  for (const [n, name, year, day, stars] of FILMS) {
    const it = { p_user: a.id, p_type: "movie", p_tmdb_id: BASE + n };
    ok(await admin.rpc("mark_seen", { ...it, p_name: name, p_poster: null, p_year: year, p_season: null, p_episodes: null }));
    const t = ok(await admin.from("titles").select("id").eq("media_type", "movie").eq("tmdb_id", BASE + n).single());
    ok(await admin.from("seen").update({ watched_on: day }).eq("user_id", a.id).eq("title_id", t.id));
    if (stars) ok(await rate("movie", BASE + n, null, stars));
  }
  for (const season of [1, 2]) ok(await admin.rpc("mark_seen", { p_user: a.id, p_type: "tv", p_tmdb_id: BASE, p_name: "Mornings", p_poster: null, p_year: 2010, p_season: season, p_episodes: [1, 2] }));
  const show = ok(await admin.from("titles").select("id").eq("media_type", "tv").eq("tmdb_id", BASE).single());
  ok(await admin.from("seen").update({ watched_on: "2025-01-01" }).eq("user_id", a.id).eq("title_id", show.id));
  for (const [season, stars] of [[1, 7], [2, 8]]) ok(await rate("tv", BASE, season, stars));
});

test("every order, with blanks last", async () => {
  assert.deepEqual(await names(a), ["Mornings", "100% Wolf_Pack", "A Better Morning", "Arrival at Dawn: Part Two", "The Zebra Café"]);
  assert.deepEqual(await names(a, { p_sort: "watched" }), ["Arrival at Dawn: Part Two", "100% Wolf_Pack", "Mornings", "The Zebra Café", "A Better Morning"]);
  assert.deepEqual(await names(a, { p_sort: "rating" }), ["100% Wolf_Pack", "Arrival at Dawn: Part Two", "Mornings", "The Zebra Café", "A Better Morning"]);
  // "A Better" is under B and "The Zebra" under Z.
  assert.deepEqual(await names(a, { p_sort: "title" }), ["100% Wolf_Pack", "Arrival at Dawn: Part Two", "A Better Morning", "Mornings", "The Zebra Café"]);
  assert.deepEqual(await names(a, { p_sort: "new" }), ["Arrival at Dawn: Part Two", "Mornings", "A Better Morning", "The Zebra Café", "100% Wolf_Pack"]);
  assert.deepEqual(await names(a, { p_sort: "old" }), ["The Zebra Café", "A Better Morning", "Mornings", "Arrival at Dawn: Part Two", "100% Wolf_Pack"]);
  assert.equal((await names(a, { p_sort: "nonsense" }))[0], "Mornings");
  assert.equal((await list(a)).find((r) => r.name === "Mornings").rating, 7.5);
});

test("watching something again counts for the date", async () => {
  ok(await admin.rpc("change_dates", { p_user: a.id, p_type: "movie", p_tmdb_id: BASE + 1, p_season: null, p_what: "again", p_day: "2026-02-02" }));
  const [first] = await list(a, { p_sort: "watched" });
  assert.deepEqual([first.name, first.last_watched, first.items], ["The Zebra Café", "2026-02-02", 1]);
});

test("search: any words, any order, accents and signs don't matter", async () => {
  assert.deepEqual(await names(a, { p_search: "cafe" }), ["The Zebra Café"]);
  assert.deepEqual(await names(a, { p_search: "  part  ARRIVAL " }), ["Arrival at Dawn: Part Two"]);
  assert.deepEqual(await names(a, { p_search: "morning", p_type: "tv" }), ["Mornings"]);
  assert.deepEqual(await names(a, { p_search: "%" }), ["100% Wolf_Pack"]);
  assert.deepEqual(await names(a, { p_search: "f_p" }), ["100% Wolf_Pack"]);
  assert.deepEqual(await names(a, { p_search: "arrival zebra" }), []);
  assert.equal((await names(a, { p_search: "   " })).length, 5);
});

test("the total counts every page, and it's only ever your own list", async () => {
  const page = await list(a, { p_limit: 2, p_offset: 2 });
  assert.deepEqual([page.length, page[0].total], [2, 5]);
  assert.deepEqual(await list(b), []);
  assert.deepEqual(await list(b, { p_search: "zebra" }), []);
});

test("the want list sorts and searches the same way", async () => {
  for (const [n] of FILMS) ok(await admin.rpc("set_want", { p_user: b.id, p_type: "movie", p_tmdb_id: BASE + n, p_on: true }));
  assert.deepEqual(await names(b, {}, "my_want_list"), ["100% Wolf_Pack", "A Better Morning", "Arrival at Dawn: Part Two", "The Zebra Café"]);
  assert.deepEqual(await names(b, { p_sort: "title" }, "my_want_list"), ["100% Wolf_Pack", "Arrival at Dawn: Part Two", "A Better Morning", "The Zebra Café"]);
  assert.deepEqual(await names(b, { p_sort: "old", p_search: "a" }, "my_want_list"), ["The Zebra Café", "A Better Morning", "Arrival at Dawn: Part Two", "100% Wolf_Pack"]);
  assert.deepEqual(await names(b, { p_type: "tv" }, "my_want_list"), []);
});
