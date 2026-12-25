import assert from "node:assert/strict";
import { test } from "node:test";
import { inOrder, nextPart, seriesName, shortName } from "../lib/series.ts";

const p = (id: number, released: string | null) => ({ id, released });
test("a series: name, order, and what's next", () => {
  assert.deepEqual(["Dune Collection", "The Godfather Collection", "Collection", "Baahubali (Collection)"].map(seriesName), ["Dune", "The Godfather", "Collection", "Baahubali"]);
  assert.deepEqual(["Dune: Part Two", "Dune", "Dune Messiah", "dune - Part Three", "Arrakis"].map((n) => shortName(n, "Dune")), ["Part Two", "Dune", "Dune Messiah", "Part Three", "Arrakis"]);
  const all = inOrder([p(4, null), p(3, "2030-01-01"), p(2, "2024-02-27"), p(1, "2021-09-15"), p(5, "2025-01-01")]);
  assert.deepEqual(all.map((x) => x.id), [1, 2, 5, 3, 4]);
  const next = (...seen: number[]) => nextPart(all, new Set(seen), "2026-12-25")?.id ?? null;
  assert.equal(next(), null);
  assert.equal(next(1), 2);
  assert.equal(next(2), 5);
  assert.equal(next(5), 1); // seen the latest one out, so back to the first they missed
  assert.equal(next(1, 2, 5), null); // the rest aren't out
});
