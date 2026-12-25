import assert from "node:assert/strict";
import { test } from "node:test";
import { bare, clean } from "../lib/clean.ts";
import { holdReason } from "../lib/word-filter.ts";

test("invisible and direction-flipping characters go; real scripts and emoji stay", () => {
  for (const blank of ["\u200b", " \u200d ", "\u3164\u3164", "\u202e", "\u0000", "\ufeff\n\n", null, undefined]) assert.equal(clean(blank), "");
  assert.equal(clean("loved\u202e it\u200b"), "loved it");
  for (const same of ["👨‍👩‍👧 night", "క్ష్మీ బాగుంది", "क्‍ष", "می‌خواهم", "❤️", "Amélie", "two\n\nlines"]) assert.equal(clean(same), same);
  assert.equal(clean("a\r\n\r\n\r\n\r\nb"), "a\n\nb");
  assert.ok(clean("Z" + "\u0301".repeat(60)).length <= 5);
});
test("the word filter sees through hidden and look-alike characters", () => {
  for (const text of ["www\u200d.example.com", "ｗｗｗ.example.com", "k\u200cys", "kill your\u200d self", "me@\u200dexample.com"]) assert.ok(holdReason(text), text);
  assert.equal(holdReason("a good film"), null);
  assert.equal(bare("ｋｙｓ"), "kys");
});
