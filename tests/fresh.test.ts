import assert from "node:assert/strict";
import { test } from "node:test";
import { lookAgain } from "../lib/fresh.ts";

test("titles looked up again: changed, gone, and left alone when TMDB doesn't answer", async () => {
  const found = await lookAgain([{ type: "movie", id: 1 }, { type: "tv", id: 2 }, { type: "movie", id: 3 }], async (r) => {
    if (r.id === 3) throw new Error("down");
    return r.id === 2 ? null : { name: "New name", poster: "/new.jpg", year: 2027, more: "ignored" };
  });
  assert.deepEqual(found, [{ type: "movie", id: 1, gone: false, name: "New name", poster: "/new.jpg", year: 2027 }, { type: "tv", id: 2, gone: true }]);
});
