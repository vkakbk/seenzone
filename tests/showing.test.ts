import assert from "node:assert/strict";
import { test } from "node:test";
import { clock, minuteIn, stageOf, type Showing } from "../lib/showing.ts";

const start = Date.parse("2026-12-26T20:00:00Z"), s: Showing = { id: 1, starts_at: "2026-12-26T20:00:00Z", paused_at: null, minutes: 100, now: "", by: "ann", people: 1 };
const at = (seconds: number, more = {}) => stageOf({ ...s, ...more }, start + seconds * 1000);
test("times read like a player's", () => {
  assert.deepEqual([minuteIn(0), minuteIn(42), minuteIn(65), minuteIn(120)], ["0 min in", "42 min in", "1h 5m in", "2h 0m in"]);
  assert.deepEqual([clock(272), clock(3729), clock(9, true), clock(-3)], ["4:32", "1:02:09", "0:00:09", "0:00"]);
});
test("counting down, play, on, paused, over, gone", () => {
  assert.deepEqual(at(-90.4), { at: "before", left: 91 });
  assert.equal(at(3)?.at, "play");
  assert.equal(at(600)?.at, "on");
  assert.deepEqual(at(9999, { paused_at: "2026-12-26T20:10:00Z" }), { at: "paused", seconds: 600 });
  assert.equal(at(6001)?.at, "over");
  assert.equal(at(6901), null);
  assert.equal(at(6901, { minutes: null })?.at, "on");
  assert.equal(at(14_401, { minutes: null }), null);
});
