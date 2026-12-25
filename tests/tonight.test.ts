import assert from "node:assert/strict";
import { test } from "node:test";
import { browseHref, discoverQuery, parseFilters } from "../lib/filters.ts";
import { askHref, fits, parseAsk, shuffle, streams } from "../lib/tonight.ts";

test("answers: nonsense is ignored, and saved services only fill in the first time", () => {
  assert.deepEqual(parseAsk({}, ["8"]), { type: "movie", mood: "", genres: [], minutes: null, services: ["8"], go: 0 });
  assert.deepEqual(parseAsk({ go: "1" }, ["8"]).services, []);
  const a = parseAsk({ go: "3", type: "movie", mood: "scare", time: "90", on: ["8", "8", "x", "119"] }, []);
  assert.deepEqual([a.genres, a.minutes, a.services, a.go], [[27], 90, ["8", "119"], 3]);
  const tv = parseAsk({ go: "-1", type: "tv", mood: "scare", time: "90" }, []);
  assert.deepEqual([tv.mood, tv.minutes, tv.go], ["", null, 0]); // no horror shows on TMDB, and 90 is a film length
  assert.deepEqual(parseAsk(Object.fromEntries([...new URL(askHref({ ...a, services: ["8"] }, 4), "http://x").searchParams]), []), { ...a, services: ["8"], go: 4 });
});

test("fits: genre, length and services in this country", () => {
  const net = [{ provider_id: 8, provider_name: "Netflix" }], t = { type: "movie" as const, genres: [{ id: 35 }], runtime: 90, episodeLength: null, watch: { IN: { flatrate: net }, US: { rent: net } } };
  const ask = (x: object) => ({ ...parseAsk({}, []), ...x });
  assert.equal(fits(t, ask({}), "IN"), true);
  assert.equal(fits(t, ask({ genres: [35, 18], minutes: 90, services: ["8"] }), "IN"), true);
  assert.equal(fits(t, ask({ services: ["8"] }), "US"), false); // to rent isn't the same as having it
  assert.equal(fits(t, ask({ genres: [27] }), "IN"), false);
  assert.equal(fits({ ...t, runtime: null }, ask({ minutes: 90 }), "IN"), false);
  assert.deepEqual(streams(t, "FR"), []);
});

test("shuffle: same number, same order, nothing lost", () => {
  const all = Array.from({ length: 30 }, (_, i) => i);
  assert.deepEqual(shuffle(all, 2), shuffle(all, 2));
  assert.notDeepEqual(shuffle(all, 1), shuffle(all, 2));
  assert.deepEqual(shuffle(all, 5).sort((a, b) => a - b), all);
});

test("browse: streaming, length and hiding what's seen", () => {
  const now = new Date("2026-12-25T12:00:00Z"), w = { country: "IN", mine: ["8", "119"] };
  const q = discoverQuery(parseFilters({ on: "mine", time: "120" }), now, w);
  assert.deepEqual([q.with_watch_providers, q.watch_region, q["with_runtime.lte"], q["with_runtime.gte"]], ["8|119", "IN", "120", "40"]);
  assert.equal(discoverQuery(parseFilters({ on: "mine" }), now, { country: "IN", mine: [] }).with_watch_providers, undefined);
  assert.equal(discoverQuery(parseFilters({ time: "150up" }), now)["with_runtime.gte"], "150");
  assert.equal(parseFilters({ type: "tv", time: "120" }).time, undefined);
  assert.equal(parseFilters({ region: "IN", on: "8" }).on, undefined);
  assert.equal(browseHref(parseFilters({ on: "8", time: "90", hide: "seen" }), 2), "/browse?on=8&time=90&hide=seen&page=2");
});
