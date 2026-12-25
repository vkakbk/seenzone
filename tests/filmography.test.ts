import assert from "node:assert/strict";
import { test } from "node:test";
import { ageAt, worksOf } from "../lib/filmography.ts";

const film = (id: number, date: string, extra = {}) => ({ id, media_type: "movie", title: `Film ${id}`, poster_path: null, release_date: date, vote_average: 7, vote_count: 100, ...extra });

test("jobs on one title are merged, newest first, undated on top", () => {
  const { groups, all } = worksOf([film(1, "2001-01-01", { character: "A" }), film(1, "2001-01-01", { character: "B" }), film(2, "2020-01-01", { character: "C" }), film(3, "", { character: "D" })], [film(2, "2020-01-01", { department: "Directing", job: "Director" })], "Acting");
  assert.deepEqual(groups.map((g) => [g.slug, g.works.map((w) => w.id)]), [["acting", [3, 2, 1]], ["directing", [2]]]);
  assert.equal(groups[0].works[2].note, "A, B");
  assert.equal(all.length, 3);
});
test("their main work comes first, talk shows last, and nothing adult", () => {
  const { groups, knownFor } = worksOf(
    [film(1, "2001-01-01", { character: "Self - Guest" }), film(2, "2002-01-01", { character: "Selfish Man" }), film(9, "2003-01-01", { adult: true, character: "X" })],
    [film(3, "2003-01-01", { department: "Costume & Make-Up", job: "Hair" }), film(4, "2004-01-01", { department: "Directing", job: "Director", vote_count: 900 }), film(5, "2005-01-01", { department: "Directing", job: "Director", vote_count: 9000, genre_ids: [10767] })], "Directing");
  assert.equal(groups[0].name, "Directing");
  assert.equal(groups.at(-1)!.name, "As themselves");
  assert.deepEqual(groups.map((g) => g.slug).sort(), ["acting", "as-themselves", "costume-make-up", "directing"]);
  assert.deepEqual(knownFor.map((w) => w.id), [4]);
});
test("ages", () => {
  assert.equal(ageAt("1980-06-15", "2026-06-14"), 45);
  assert.equal(ageAt("1980-06-15", "2026-06-15T00:00:00Z"), 46);
});
test("what counts as their own work, for telling followers", () => {
  const { real, all } = worksOf([film(1, "", { character: "Lead" }), film(2, "2020-01-01", { character: "Self" }), film(3, "2020-01-01", { character: "Guest", genre_ids: [10767] })], [film(4, "2020-01-01", { department: "Thanks", job: "Thanks" }), film(2, "2020-01-01", { department: "Production", job: "Producer" })], "Acting");
  assert.deepEqual([real.map((w) => w.id), all.length], [[1, 2], 4]);
});

test("somebody with no credits", () => assert.deepEqual(worksOf([], [], ""), { groups: [], knownFor: [], all: [], real: [] }));
