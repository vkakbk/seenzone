// The bell, and how far you've got in each show.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const BASE = 910_000_000 + Math.floor(Math.random() * 80_000_000);
let next = 0, boss, mod;
const bell = async (p) => ok(await p.db.rpc("my_bell"));
const count = async (p) => ok(await p.db.rpc("bell_count"));
const nameOf = async (p) => ok(await admin.from("profiles").select("username").eq("id", p.id).single()).username;
const say = (p, room, body, to = null, hold = null) => admin.rpc("post_message", { p_user: p.id, p_room: room, p_body: body, p_hold_reason: hold, p_reply_to: to }).single().then(ok);
async function room(...people) {
  const film = BASE + ++next;
  ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: film, p_name: "Bell Film", p_poster: null, p_year: 2026 }));
  const id = ok(await boss.db.rpc("open_room", { p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null }));
  await Promise.all(people.map((p) => p.db.rpc("accept_warning", { p_room: id }).then(ok)));
  return id;
}
before(async () => {
  [boss, mod] = await Promise.all([person("bboss"), person("bmod")]);
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
});

test("a reply rings once, until you read it or go into the room", async () => {
  const [a, b] = await Promise.all([person("ba"), person("bb")]);
  const id = await room(a, b);
  const first = await say(a, id, "loved the ending");
  await new Promise((r) => setTimeout(r, 2100)); // the room's short gap between messages
  await say(a, id, "me again", first.id); // answering yourself doesn't ring
  assert.equal(await count(a), 0);
  await say(b, id, "so did I", first.id);
  const [n] = await bell(a);
  assert.deepEqual([n.kind, n.who, n.title, n.room_id, n.words, n.unread], ["reply", await nameOf(b), "Bell Film", id, "so did I", true]);
  assert.equal(await count(b), 0);
  ok(await b.db.rpc("read_bell", { p_until: new Date(Date.now() + 1e6).toISOString() })); // someone else's bell doesn't touch mine
  assert.equal(await count(a), 1);
  ok(await a.db.rpc("read_bell", { p_until: new Date(Date.now() - 1e6).toISOString() })); // newer than the page showed: still counts
  assert.equal(await count(a), 1);
  ok(await a.db.rpc("read_bell", { p_until: n.at }));
  assert.deepEqual([await count(a), (await bell(a)).length], [0, 1]);
  await new Promise((r) => setTimeout(r, 2100));
  await say(b, id, "one more thing", first.id);
  assert.equal(await count(a), 1);
  ok(await a.db.rpc("room_info", { p_room: id }));
  assert.equal(await count(a), 0);
  assert.ok((await visitor().rpc("my_bell")).error);
});

test("held, removed, blocked and erased replies don't ring", async () => {
  const [a, b, c] = await Promise.all([person("bc"), person("bd"), person("be")]);
  const id = await room(a, b, c);
  const first = await say(a, id, "hello all");
  const held = await say(b, id, "see this link", first.id, "Link");
  assert.equal(await count(a), 0);
  ok(await mod.db.rpc("mod_message", { p_message: held.id, p_action: "approve" }));
  assert.equal(await count(a), 1);
  ok(await mod.db.rpc("mod_message", { p_message: held.id, p_action: "remove" }));
  assert.equal(await count(a), 0);
  const rude = await say(c, id, "nonsense", first.id);
  assert.equal(await count(a), 1);
  ok(await a.db.rpc("block_author", { p_message: rude.id }));
  assert.equal(await count(a), 0);
  await new Promise((r) => setTimeout(r, 2100));
  await say(b, id, "hi", first.id);
  assert.equal(await count(a), 1);
  ok(await admin.rpc("delete_account", { p_user: b.id, p_username: await nameOf(b) }));
  assert.equal(await count(a), 0);
});

test("moderator decisions ring: a review checked or removed, a strike, an answered appeal", async () => {
  const a = await person("bf");
  const film = BASE + ++next;
  ok(await admin.rpc("mark_seen", { p_user: a.id, p_type: "movie", p_tmdb_id: film, p_name: "Reviewed", p_poster: null, p_year: 2026, p_season: null, p_episodes: null }));
  const write = (hold) => admin.rpc("save_review", { p_user: a.id, p_type: "movie", p_tmdb_id: film, p_season: null, p_body: "a fine film", p_spoiler: false, p_hold_reason: hold }).then(ok);
  await write("Link");
  const { id } = ok(await admin.from("reviews").select("id").eq("user_id", a.id).single());
  ok(await mod.db.rpc("mod_decide", { p_review: id, p_action: "approve" }));
  assert.deepEqual((await bell(a)).map((n) => [n.kind, n.title]), [["review_ok", "Reviewed"]]);
  await write("Link"); await write(null); // your own edits aren't news
  assert.equal((await bell(a)).length, 1);
  ok(await mod.db.rpc("mod_decide", { p_review: id, p_action: "remove" }));
  assert.deepEqual((await bell(a)).map((n) => n.kind), ["review_removed"]);
  ok(await a.db.rpc("make_appeal", { p_type: "review", p_id: id, p_body: "it was fine really" }));
  const appeal = ok(await boss.db.rpc("mod_appeals")).find((x) => x.body === "it was fine really");
  ok(await boss.db.rpc("decide_appeal", { p_id: appeal.id, p_overturn: true, p_reply: "" }));
  ok(await mod.db.rpc("give_strike", { p_username: await nameOf(a), p_rule: "spam", p_note: "Adverts", p_from: null }));
  assert.deepEqual((await bell(a)).map((n) => n.kind).sort(), ["appeal_yes", "strike"]);
  assert.equal(await count(a), 2);
  assert.equal(ok(await a.db.rpc("my_data")).notifications.length, 2);
});

test("shows: the furthest episode counts, specials don't, and stopping lasts until you watch more", async () => {
  const a = await person("bg"), b = await person("bh");
  const show = BASE + ++next;
  const see = (season, episodes, id = show) => admin.rpc("mark_seen", { p_user: a.id, p_type: "tv", p_tmdb_id: id, p_name: "Show", p_poster: null, p_year: 2024, p_season: season, p_episodes: episodes }).then(ok);
  const mine = async () => ok(await a.db.rpc("my_shows", { p_limit: 10 })).filter((s) => s.tmdb_id === show).map((s) => [s.season, s.episode, s.stopped]);
  await see(0, [4]);
  assert.deepEqual(await mine(), []);
  await see(2, [3, 10]); await see(1, [12]);
  assert.deepEqual(await mine(), [[2, 10, false]]);
  const stop = (p, on) => admin.rpc("stop_show", { p_user: p.id, p_tmdb_id: show, p_stop: on });
  await fails(stop(b, true), "not_seen");
  ok(await stop(a, true));
  assert.deepEqual(await mine(), [[2, 10, true]]);
  assert.equal(ok(await a.db.rpc("my_data")).shows_you_stopped.length, 1);
  await see(2, [11]);
  assert.deepEqual(await mine(), [[2, 11, false]]);
  ok(await stop(a, true)); ok(await stop(a, false));
  assert.deepEqual(await mine(), [[2, 11, false]]);
  assert.deepEqual(ok(await b.db.rpc("my_shows", { p_limit: 10 })), []);
  assert.ok((await a.db.rpc("stop_show", { p_user: a.id, p_tmdb_id: show, p_stop: true })).error);
});
