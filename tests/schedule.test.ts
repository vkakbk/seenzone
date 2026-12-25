import assert from "node:assert/strict";
import { test } from "node:test";
import { fewAtATime, nextAfter, whenOut } from "../lib/schedule.ts";

const ep = (number: number, airDate: string | null = "2024-01-01") => ({ number, name: `Part ${number}`, airDate });
const show: Record<number, ReturnType<typeof ep>[]> = { 0: [ep(1)], 1: [ep(1), ep(2), ep(3)], 2: [], 3: [ep(14), ep(15)] };
const load = async (s: number) => show[s];
const after = async (season: number, episode: number) => { const n = await nextAfter({ season, episode }, [3, 0, 2, 1], load); return n && [n.season, n.episode]; };

test("the next episode follows the furthest one seen, across seasons and odd numbering", async () => {
  assert.deepEqual(await after(1, 1), [1, 2]);
  assert.deepEqual(await after(1, 3), [3, 14]); // season 2 is empty, and season 3 carries on counting
  assert.deepEqual(await after(3, 14), [3, 15]);
  assert.equal(await after(3, 15), null);
});
test("out now lasts two weeks", () => {
  const now = new Date("2026-06-20T12:00:00Z");
  assert.deepEqual(["2026-07-01", "2026-06-10", "2026-05-01", null].map((d) => whenOut(d, now)), ["soon", "now", null, "unknown"]);
});
test("a long list is worked through a few at a time, in order", async () => {
  let busy = 0, most = 0;
  const out = await fewAtATime([1, 2, 3, 4, 5, 6, 7], 3, async (n) => { most = Math.max(most, ++busy); await new Promise((r) => setTimeout(r, 5)); busy--; return n * 2; });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14]);
  assert.equal(most, 3);
});
