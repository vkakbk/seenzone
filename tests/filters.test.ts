import assert from "node:assert/strict";
import { test } from "node:test";
import { browseHref, discoverQuery, isOut, parseFilters, safeNext } from "../lib/filters.ts";

const now = new Date("2026-12-25T12:00:00Z");

test("region shows recent cinema releases and switches off TV and year", () => {
  const f = parseFilters({ region: "IN", type: "tv", year: "1999", sort: "latest", language: "te" });
  assert.equal(f.type, "movie");
  const q = discoverQuery(f, now);
  assert.equal(q.region, "IN");
  assert.equal(q["release_date.gte"], "2026-10-26");
  assert.equal(q["release_date.lte"], "2026-12-25");
  assert.equal(q.with_original_language, "te");
  assert.equal(q.primary_release_year, undefined);
});
test("tv uses tv field names", () => {
  const q = discoverQuery(parseFilters({ type: "tv", year: "2020", country: "KR", sort: "latest", rating: "8" }), now);
  assert.equal(q.first_air_date_year, "2020");
  assert.equal(q["first_air_date.lte"], "2026-12-25");
  assert.equal(q.with_origin_country, "KR");
  assert.equal(q["vote_average.gte"], "8");
});
test("malformed input is ignored", () => {
  const f = parseFilters({ region: "india", country: ["U$"], genre: "1,2", rating: "99", year: "abc", page: "-4", sort: "x" });
  assert.deepEqual(f, { type: "movie", region: undefined, country: undefined, language: undefined, genre: undefined, rating: undefined, year: undefined, on: undefined, time: undefined, hide: undefined, sort: "hot", page: 1 });
});
test("page links keep the filters", () => {
  assert.equal(browseHref(parseFilters({ type: "tv", genre: "18" }), 3), "/browse?type=tv&genre=18&page=3");
});
test("only local return addresses are allowed", () => {
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "/a\\b", "/\t/evil.com", undefined]) assert.equal(safeNext(bad), "/");
  assert.equal(safeNext("/tv/1?season=2"), "/tv/1?season=2");
});
test("release check", () => {
  assert.equal(isOut("2026-12-26", now), true);
  assert.equal(isOut("2026-12-28", now), false);
  assert.equal(isOut(null, now), false);
});
test("top rated needs enough votes, fewer for one language or region", () => {
  const votes = (p: object) => discoverQuery(parseFilters({ sort: "top", ...p }), now)["vote_count.gte"];
  assert.deepEqual([votes({}), votes({ type: "tv" }), votes({ language: "te" }), votes({ region: "IN" })], ["1000", "500", "50", "10"]);
});
