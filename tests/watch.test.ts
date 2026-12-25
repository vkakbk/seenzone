import assert from "node:assert/strict";
import { test } from "node:test";
import { castOf, crewOf } from "../lib/credits.ts";
import { isPageOn, officialSite, pickTrailer, watchGroups } from "../lib/watch.ts";

const video = (key: string, extra = {}) => ({ site: "YouTube", type: "Trailer", key, name: key, official: true, iso_639_1: "en", published_at: "2026-01-01", ...extra });

test("official trailers first, then the film's language, then the newest", () => {
  const pick = (...v: ReturnType<typeof video>[]) => pickTrailer(v, "te")?.key;
  assert.equal(pick(video("english"), video("fanmade", { official: false, iso_639_1: "te" })), "english");
  assert.equal(pick(video("english"), video("telugu", { iso_639_1: "te" })), "telugu");
  assert.equal(pick(video("older1"), video("newer1", { published_at: "2026-05-01" })), "newer1");
  assert.equal(pick(video("teaser", { type: "Teaser" }), video("trailer", { official: false })), "trailer");
  assert.equal(pick(video("clip12", { type: "Clip" }), video("vimeo1", { site: "Vimeo" }), video('x"><script>')), undefined);
});
test("a service links straight to the title only when the official page is there", () => {
  assert.equal(isPageOn("Netflix", "https://www.netflix.com/title/1"), true);
  assert.equal(isPageOn("Amazon Prime Video", "https://www.primevideo.com/detail/1"), true);
  assert.equal(isPageOn("Apple TV", "https://tv.apple.com/show/1"), true);
  assert.equal(isPageOn("Apple TV Store", "https://tv.apple.com/show/1"), false);
  assert.equal(isPageOn("Netflix", "https://www.dunemovie.com"), false);
  assert.equal(isPageOn("Netflix", "https://netflix.com.evil.example/x"), false);
  assert.equal(officialSite("javascript:alert(1)"), null);
  assert.equal(officialSite(""), null);
});
test("watch options are grouped, without repeats", () => {
  const s = (id: number, name: string) => ({ provider_id: id, provider_name: name, logo_path: null });
  const groups = watchGroups({ link: "https://www.themoviedb.org/movie/1/watch", free: [s(1, "Tube")], ads: [s(1, "Tube")], buy: [s(2, "Shop")] }, null);
  assert.deepEqual(groups.map((g) => [g.label, g.services.length]), [["Free", 1], ["Buy", 1]]);
  assert.deepEqual(watchGroups(undefined), []);
});
test("everyone appears once, with all their jobs", () => {
  const p = (id: number, extra: object) => ({ id, name: `P${id}`, profile_path: null, ...extra });
  assert.deepEqual(castOf([p(1, { character: "A" }), p(1, { character: "B" }), p(2, { roles: [{ character: "C" }], total_episode_count: 3 })]).map((x) => [x.role, x.episodes]), [["A, B", null], ["C", 3]]);
  const crew = crewOf([p(1, { job: "Mixer", department: "Sound" }), p(2, { job: "Director", department: "Directing" }), p(1, { job: "Foley", department: "Sound" })]);
  assert.deepEqual(crew.map((d) => [d.name, d.people.map((x) => x.role)]), [["Directing", ["Director"]], ["Sound", ["Mixer, Foley"]]]);
});
