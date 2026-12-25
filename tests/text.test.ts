import assert from "node:assert/strict";
import { test } from "node:test";
import { coverSpoilers, splitSpoilers, withoutMarks } from "../lib/spoilers.ts";
import { holdReason } from "../lib/word-filter.ts";

test("spoiler marks", () => {
  assert.deepEqual(splitSpoilers("He dies >!in the tunnel!< sadly"), [{ text: "He dies ", spoiler: false }, { text: "in the tunnel", spoiler: true }, { text: " sadly", spoiler: false }]);
  assert.deepEqual(splitSpoilers("no marks >! left open"), [{ text: "no marks >! left open", spoiler: false }]);
  assert.equal(withoutMarks(">!a!<b>!c!<"), "abc");
  assert.equal(coverSpoilers("So >!she did it!< and >!cut off he"), "So [spoiler] and [spoiler]");
});
test("swearing and ordinary film talk go straight up", () => {
  for (const fine of [
    "Holy shit, that was fucking brilliant. I lost my mind!!!", "THE BRIDGE SCENE AAAAAAAAAAAAAAA", "Dick Van Dyke is a legend. Pass the damn popcorn.",
    "It made $1 000 000 000 in 12 days, 10/10", "Loved it.to me it was perfect", "The killer hides in the hotel. Scunthorpe, assassins, classic bass.", "The fire retardant suit scene was tense",
    "Niger is a beautiful setting, and the chinks of light... ok maybe not that one".slice(0, 28),
  ]) assert.equal(holdReason(fine), null, fine);
});
test("links, contact details, threats and slurs wait", () => {
  assert.equal(holdReason("watch free at https://bad.example/x"), "Link");
  assert.equal(holdReason("go to moviez.xyz now"), "Link");
  assert.equal(holdReason("join t.me/leaks"), "Link");
  assert.equal(holdReason("mail me at a@b.com"), "Contact details");
  assert.equal(holdReason("just kys if you liked it"), "Possible threat or harassment");
  assert.equal(holdReason("what a r3tard"), "Possible slur");
});
