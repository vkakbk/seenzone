import assert from "node:assert/strict";
import { test } from "node:test";
import { listHref, parseList } from "../lib/my-list.ts";

test("only sorts that exist, and only for the right list", () => {
  assert.deepEqual(parseList({ sort: "rating", type: "tv", q: "  dune ", page: "3" }, "seen"), { q: "dune", sort: "rating", type: "tv", page: 3 });
  assert.deepEqual(parseList({ sort: "rating", type: "book", q: ["a", "b"], page: "-1" }, "want"), { q: "a", sort: "marked", type: undefined, page: 1 });
});
test("addresses leave out what's normal, and survive a round trip", () => {
  assert.equal(listHref("seen", { q: "", sort: "marked", page: 1 }), "/seen");
  const view = { q: "tom & jerry?", sort: "title", type: "movie" as const, page: 2 };
  const url = new URL(listHref("want", view), "http://x");
  assert.equal(url.searchParams.get("show"), "want");
  assert.deepEqual(parseList(Object.fromEntries(url.searchParams), "want"), view);
});
