import assert from "node:assert/strict";
import { test } from "node:test";
import { episodesText, isDay, isMonth, localToday, monthDays, stepMonth, thisMonth } from "../lib/dates.ts";

test("days and months: real ones only", () => {
  assert.deepEqual(["2024-02-29", "2023-02-29", "2024-2-9", null, "2024-02-29x"].map(isDay), [true, false, false, false, false]);
  assert.deepEqual(["2024-12", "2024-13", ["2024-12"]].map(isMonth), [true, false, false]);
  assert.equal(localToday(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.deepEqual([stepMonth("2026-01", -1), stepMonth("2026-12", 1)], ["2025-12", "2027-01"]);
  assert.deepEqual(thisMonth(new Date("2026-12-31T19:00:00Z")), { now: "2026-12", latest: "2027-01" });
  const feb = monthDays("2026-02"); // starts on a Sunday
  assert.deepEqual([feb.blanks, feb.days.length, feb.days[27]], [6, 28, "2026-02-28"]);
});

test("episodes are written as runs", () => {
  assert.equal(episodesText([3, 1, 2, 5, 9, 8]), "episodes 1–3, 5, 8–9");
  assert.equal(episodesText([4]), "episode 4");
});
