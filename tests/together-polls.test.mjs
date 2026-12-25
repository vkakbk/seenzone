// Picking with a friend, and polls in rooms.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const BASE = 910_000_000 + Math.floor(Math.random() * 80_000_000);
const nameOf = async (p) => ok(await admin.from("profiles").select("username").eq("id", p.id).single()).username;
const film = (n) => admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: BASE + n, p_name: `Shared ${n}`, p_poster: null, p_year: 2020 }).then(ok);
const want = (p, n) => admin.rpc("set_want", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + n, p_on: true }).then(ok);
const see = (p, n) => admin.rpc("mark_seen", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + n, p_name: `Shared ${n}`, p_poster: null, p_year: 2020, p_season: null, p_episodes: null }).then(ok);
const follow = (a, name, on = true) => admin.rpc("set_follow", { p_user: a.id, p_username: name, p_on: on }).then(ok);
const ask = (a, name) => admin.rpc("ask_match", { p_user: a.id, p_username: name });
const both = async (a, name) => ok(await a.db.rpc("both_want", { p_username: name })).map((t) => t.tmdb_id - BASE);
const stand = async (a, name) => ok(await a.db.rpc("how_we_stand", { p_username: name }))[0].together;
const bell = async (a) => ok(await a.db.rpc("my_bell")).map((n) => n.kind);
let boss, mod;
before(async () => {
  [boss, mod] = await Promise.all([person("tpboss"), person("tpmod")]);
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
  await Promise.all([1, 2, 3, 4, 5].map(film));
});

test("picking together needs both to follow and both to agree, and shows only the overlap", async () => {
  const [a, b, c] = await Promise.all([person("ta"), person("tb"), person("tc")]);
  const [an, bn] = [await nameOf(a), await nameOf(b)];
  await Promise.all([want(a, 1), want(a, 2), want(b, 2), want(b, 3), want(c, 2)]);
  await fails(ask(a, bn), "not_mutual");
  await follow(a, bn);
  await fails(ask(a, bn), "not_mutual");
  await follow(b, an);
  ok(await ask(a, bn)); ok(await ask(a, bn)); // asking twice isn't agreeing
  assert.deepEqual([await stand(a, bn), await stand(b, an)], ["asked", "asks_me"]);
  assert.deepEqual([await both(a, bn), await both(b, an)], [[], []]);
  assert.equal((await bell(b)).filter((k) => k === "match_ask").length, 1);
  assert.equal(ok(await a.db.rpc("my_matches"))[0].titles, null);
  ok(await ask(b, an));
  assert.deepEqual([await both(a, bn), await both(b, an)], [[2], [2]]);
  assert.deepEqual([await both(c, an), await both(c, bn)], [[], []]);
  assert.ok((await bell(a)).includes("match_yes"));
  assert.equal((await bell(b)).includes("match_ask"), false); // answered, so it's no longer a question
  assert.deepEqual(ok(await a.db.rpc("my_matches")).map((m) => [m.username, m.state, m.titles]), [[bn, "on", 1]]);
  await see(b, 2);
  assert.deepEqual(await both(a, bn), []);
  assert.equal(ok(await a.db.rpc("my_data")).picking_together[0].with, bn);
  // Nobody but the two of them, and nobody on their behalf
  for (const who of [visitor(), c.db]) assert.ok((await who.rpc("ask_match", { p_user: a.id, p_username: bn })).error);
  for (const name of ["both_want", "end_match"]) assert.ok((await visitor().rpc(name, { p_username: an })).error);
  assert.ok((await c.db.from("matches").select("*")).error);
  ok(await c.db.rpc("end_match", { p_username: an }));
  assert.equal(await stand(a, bn), "on");
});
test("saying no, stopping, unfollowing, blocking and leaving all end it", async () => {
  const [a, b] = await Promise.all([person("td"), person("te")]);
  const [an, bn] = [await nameOf(a), await nameOf(b)];
  await Promise.all([want(a, 1), want(b, 1)]);
  const start = async () => { await follow(a, bn); await follow(b, an); ok(await ask(a, bn)); ok(await ask(b, an)); assert.deepEqual(await both(a, bn), [1]); };
  await follow(a, bn); await follow(b, an); ok(await ask(a, bn));
  ok(await b.db.rpc("end_match", { p_username: an })); // no thanks
  assert.equal(await stand(a, bn), null);
  await start();
  ok(await a.db.rpc("end_match", { p_username: bn }));
  assert.deepEqual([await both(a, bn), await both(b, an)], [[], []]);
  await start(); await follow(b, an, false);
  assert.deepEqual(await both(a, bn), []);
  await start(); ok(await a.db.rpc("drop_follower", { p_username: bn }));
  assert.deepEqual(await both(b, an), []);
  await start();
  assert.ok((await bell(b)).filter((k) => k === "match_ask").length <= 1);
  ok(await b.db.rpc("block_person", { p_username: an }));
  assert.deepEqual([await both(a, bn), await both(b, an)], [[], []]);
  await fails(ask(a, bn), "not_mutual");
  ok(await b.db.rpc("unblock", { p_username: an }));
  await start();
  ok(await admin.rpc("delete_account", { p_user: b.id, p_username: bn }));
  assert.deepEqual([ok(await a.db.rpc("my_matches")), await both(a, bn)], [[], []]);
});

test("both people asking at the same moment starts it", async () => {
  const [a, b] = await Promise.all([person("tf"), person("tg")]);
  const [an, bn] = [await nameOf(a), await nameOf(b)];
  await follow(a, bn); await follow(b, an);
  await Promise.all([ask(a, bn), ask(b, an)]);
  assert.equal(await stand(a, bn), "on");
});

async function room(n) { return ok(await boss.db.rpc("open_room", { p_type: "movie", p_tmdb_id: BASE + n, p_season: null, p_episode: null })); }
const poll = (p, id, body, choices, hold = null) => admin.rpc("post_message", { p_user: p.id, p_room: id, p_body: body, p_hold_reason: hold, p_poll: choices }).single();
const vote = (p, m, choice) => admin.rpc("vote_in_poll", { p_user: p.id, p_message: m, p_choice: choice });
const read = async (p, id) => ok(await p.db.rpc("list_messages", { p_room: id, p_before: null }));

test("polls: only people who've seen it, one vote each, and it can be changed", async () => {
  const id = await room(4);
  const [a, b, peek] = await Promise.all([person("pa"), person("pb"), person("pc")]);
  await Promise.all([see(a, 4), see(b, 4)]);
  ok(await peek.db.rpc("accept_warning", { p_room: id }));
  await fails(poll(peek, id, "Any good?", ["Yes", "No"]), "not_seen_poll");
  for (const bad of [["Yes"], ["Yes", " yes "], ["Yes", ""], ["1", "2", "3", "4", "5"], ["Yes", "x".repeat(81)], ["Yes", null], []]) await fails(poll(a, id, "Any good?", bad), "bad_poll");
  await fails(poll(a, id, "q".repeat(201), ["Yes", "No"]), "bad_poll");
  const m = ok(await poll(a, id, "Any good?", [" Yes ", "No", "Bits of it"])).id;
  await fails(vote(peek, m, 1), "not_seen_poll");
  assert.deepEqual(ok(await vote(a, m, 1)), [1, 0, 0]);
  assert.deepEqual(ok(await vote(b, m, 1)), [2, 0, 0]);
  assert.deepEqual(ok(await vote(b, m, 1)), [2, 0, 0]);
  assert.deepEqual(ok(await vote(b, m, 3)), [1, 0, 1]);
  for (const choice of [0, 4, -1, null]) await fails(vote(b, m, choice), "not_found");
  const [seenBy] = await read(b, id);
  assert.deepEqual([seenBy.poll, seenBy.votes, seenBy.my_vote], [["Yes", "No", "Bits of it"], [1, 0, 1], 3]);
  assert.equal((await read(peek, id))[0].my_vote, null);
  for (const who of [visitor(), b.db]) assert.ok((await who.rpc("vote_in_poll", { p_user: a.id, p_message: m, p_choice: 2 })).error);
  assert.ok((await b.db.from("message_votes").select("*")).error); // who voted for what stays secret
  assert.equal(ok(await b.db.rpc("my_data")).poll_votes[0].picked, "Bits of it");
  // Muted people, closed polls and locked rooms take no votes
  ok(await mod.db.rpc("mod_room", { p_room: id, p_action: "lock" }));
  await fails(vote(b, m, 1), "room_closed");
  ok(await mod.db.rpc("mod_room", { p_room: id, p_action: "reopen" }));
  ok(await admin.rpc("delete_account", { p_user: b.id, p_username: await nameOf(b) }));
  assert.deepEqual((await read(a, id))[0].votes, [1, 0, 0]);
});
test("polls are held, reported and removed like any message, choices included", async () => {
  const id = await room(5);
  const [a, b] = await Promise.all([person("pd"), person("pe")]);
  await Promise.all([see(a, 5), see(b, 5)]);
  const held = ok(await poll(a, id, "Which one?", ["Fine", "Rude word"], "Word")).id;
  assert.equal((await read(b, id)).length, 0);
  await fails(vote(b, held, 1), "not_found");
  const queue = ok(await mod.db.rpc("mod_messages")).find((x) => x.id === held);
  assert.match(queue.body, /Which one\?\n- Fine\n- Rude word/);
  ok(await mod.db.rpc("mod_message", { p_message: held, p_action: "approve" }));
  ok(await vote(b, held, 1));
  ok(await admin.rpc("report_message", { p_user: b.id, p_message: held, p_reason: "abuse" }));
  ok(await mod.db.rpc("give_strike", { p_username: await nameOf(a), p_rule: "abuse", p_note: "that choice", p_from: `message:${held}` }));
  assert.match(ok(await a.db.rpc("my_standing")).find((x) => x.kind === "strike").evidence, /Rude word/);
  ok(await mod.db.rpc("mod_message", { p_message: held, p_action: "remove" }));
  await fails(vote(b, held, 1), "not_found");
});
