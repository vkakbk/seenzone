// Replies under a review: who may, holding, reporting, removing, the bell, and leaving.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const FILM = 910_000_000 + Math.floor(Math.random() * 80_000_000), spot = { p_type: "movie", p_tmdb_id: FILM, p_season: null };
const nameOf = async (p) => ok(await admin.from("profiles").select("username").eq("id", p.id).single()).username;
const reply = (p, body, { spoiler = false, hold = null, to = review } = {}) => admin.rpc("reply_to_review", { p_user: p.id, p_review: to, p_body: body, p_spoiler: spoiler, p_hold_reason: hold }).single();
const read = async (db) => ok(await db.rpc("list_replies", { p_review: review })).map((r) => r.body);
const bell = async (p) => ok(await p.db.rpc("my_bell")).filter((n) => n.kind === "review_reply");
let boss, mod, author, a, b, review;
before(async () => {
  [boss, mod, author, a, b] = await Promise.all(["rboss", "rmod", "rau", "ra", "rb"].map((n) => person(n)));
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
  ok(await admin.rpc("mark_seen", { p_user: author.id, p_type: "movie", p_tmdb_id: FILM, p_name: "Replied to", p_poster: null, p_year: 2020, p_season: null, p_episodes: null }));
  ok(await admin.rpc("save_review", { p_user: author.id, ...spot, p_body: "A thoughtful review.", p_spoiler: false, p_hold_reason: null }));
  review = ok(await visitor().rpc("list_reviews", { ...spot, p_sort: "top", p_limit: 10, p_offset: 0 }))[0].id;
});

test("anyone signed in can reply, everyone can read, and the author is told", async () => {
  ok(await reply(a, "I agree")); ok(await reply(author, "Thanks!")); ok(await reply(b, "He dies", { spoiler: true }));
  assert.deepEqual(await read(visitor()), ["I agree", "Thanks!", "He dies"]);
  assert.deepEqual((await bell(author)).map((n) => [n.words, n.room_id, n.title]).sort(), [["I agree", review, "Replied to"], [null, review, "Replied to"]].sort()); // a spoiler isn't quoted
  assert.equal(ok(await visitor().rpc("list_reviews", { ...spot, p_sort: "new", p_limit: 10, p_offset: 0 }))[0].replies, 3);
  assert.equal(ok(await visitor().rpc("one_review", { p_id: review })).replies, 3);
  await fails(reply(a, "x", { to: 1e12 }), "not_found");
  assert.ok((await reply(a, "x".repeat(501))).error);
  for (const db of [visitor(), b.db]) assert.ok((await db.rpc("reply_to_review", { p_user: a.id, p_review: review, p_body: "fake", p_spoiler: false, p_hold_reason: null })).error);
  const mine = ok(await a.db.rpc("list_replies", { p_review: review })).find((r) => r.mine);
  await fails(b.db.rpc("delete_review_reply", { p_reply: mine.id }), "not_found");
  ok(await a.db.rpc("delete_review_reply", { p_reply: mine.id }));
  assert.equal((await bell(author)).length, 1);
  assert.equal(ok(await b.db.rpc("my_data")).replies_to_reviews.length, 1);
});
test("held, approved, reported, marked as a spoiler, removed, and used as evidence", async () => {
  const held = ok(await reply(a, "rude words", { hold: "Word" }));
  assert.equal(held.held, true);
  assert.ok((await read(a.db)).includes("rude words")); assert.ok(!(await read(b.db)).includes("rude words"));
  const waiting = ok(await mod.db.rpc("mod_waiting"));
  assert.ok(ok(await mod.db.rpc("mod_replies")).some((r) => r.id === held.id));
  assert.ok((await a.db.rpc("mod_replies")).error);
  ok(await mod.db.rpc("mod_reply", { p_reply: held.id, p_action: "approve" }));
  assert.ok(ok(await mod.db.rpc("mod_waiting")) < waiting);
  await fails(admin.rpc("report_reply", { p_user: a.id, p_reply: held.id, p_reason: "abuse", p_details: "" }), "own_reply");
  ok(await admin.rpc("report_reply", { p_user: b.id, p_reply: held.id, p_reason: "spoiler", p_details: "gives it away" }));
  assert.equal(ok(await mod.db.rpc("mod_replies")).find((r) => r.id === held.id).reports[0].details, "gives it away");
  ok(await mod.db.rpc("mod_reply", { p_reply: held.id, p_action: "spoiler" }));
  assert.equal(ok(await b.db.rpc("list_replies", { p_review: review })).find((r) => r.id === held.id).spoiler, true);
  ok(await mod.db.rpc("mod_reply", { p_reply: held.id, p_action: "remove" }));
  assert.ok(!(await read(a.db)).includes("rude words"));
  await fails(a.db.rpc("delete_review_reply", { p_reply: held.id }), "not_found"); // the record stays
  ok(await mod.db.rpc("give_strike", { p_username: await nameOf(a), p_rule: "abuse", p_note: "that reply", p_from: `reply:${held.id}` }));
  assert.equal(ok(await a.db.rpc("my_standing")).find((x) => x.kind === "strike").evidence, "rude words");
  assert.ok(ok(await boss.db.rpc("mod_log", { p_before: null })).some((l) => l.target_table === "review_replies"));
});
test("blocking, new accounts, deleted reviews and leaving", async () => {
  const fresh = await person("rnew", { age: 0 });
  await fails(reply(fresh, "see example.com", { hold: "Link" }), "no_links_yet");
  ok(await author.db.rpc("block_person", { p_username: await nameOf(b) }));
  await fails(reply(b, "again"), "cant_reply");
  assert.ok(!(await read(author.db)).includes("He dies"));
  ok(await reply(fresh, "first one"));
  ok(await admin.rpc("delete_account", { p_user: fresh.id, p_username: await nameOf(fresh) }));
  assert.ok(!(await read(visitor())).includes("first one"));
  ok(await admin.rpc("delete_review", { p_user: author.id, p_review: review }));
  assert.deepEqual(await read(visitor()), []);
  assert.equal(ok(await visitor().rpc("one_review", { p_id: review })), null);
  await fails(reply(a, "too late"), "not_found");
});
