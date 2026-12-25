import assert from "node:assert/strict";
import { test } from "node:test";
import { splitMentions, typingName } from "../lib/mentions.ts";

const known = new Set(["ann", "bob_2"]);
test("names in a message", () => {
  assert.deepEqual(splitMentions("hey @Ann, ask @bob_2!", known), [{ text: "hey " }, { text: "@Ann", name: "ann" }, { text: ", ask " }, { text: "@bob_2", name: "bob_2" }, { text: "!" }]);
  for (const plain of ["mail me: x@ann", "@anna", "@stranger", "@@ann", "a.@ann", "no names", "@ ann"]) assert.deepEqual(splitMentions(plain, known), [{ text: plain }]);
});
test("a name being typed", () => {
  assert.deepEqual(typingName("hello @An", 9), { from: 6, start: "an" });
  assert.deepEqual(typingName("@", 1), { from: 0, start: "" });
  assert.deepEqual(typingName("@an and more", 3), { from: 0, start: "an" });
  for (const [text, at] of [["hello", 5], ["x@an", 4], ["@an ", 4]] as const) assert.equal(typingName(text, at), null);
});
