// Where you left off in a room.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const base = 200_000_000 + Math.floor(Math.random() * 700_000_000);
const spot = (n) => ({ p_type: "movie", p_tmdb_id: base + n, p_season: null, p_episode: null });
let ann, bob, cat, boss;
const open = async (n) => {
  ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: base + n, p_name: `Film ${n}`, p_poster: null, p_year: 2026 }));
  const id = ok(await boss.db.rpc("open_room", spot(n)));
  ok(await boss.db.rpc("mod_room", { p_room: id, p_action: "slow", p_seconds: 0 }));
  await Promise.all([ann, bob, cat].map((p) => p.db.rpc("accept_warning", { p_room: id }).then(ok)));
  return id;
};
const say = async (who, room, body) => { await admin.from("moderation_settings").select("only_row"); return ok(await admin.rpc("post_message", { p_user: who.id, p_room: room, p_body: body, p_hold_reason: null }).single()).id; };
const info = async (p, room) => { const [i] = ok(await p.db.rpc("room_info", { p_room: room })); return [i.last_read, i.unread]; };
const been = async (p) => ok(await p.db.rpc("rooms_been")).map((r) => [r.id, r.unread]);

before(async () => {
  [ann, bob, cat, boss] = await Promise.all([person("ann"), person("bob"), person("cat"), person("boss")]);
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
});

test("it remembers how far you got, counts what others said since, and never goes back", async () => {
  const room = await open(1), other = await open(2);
  const first = await say(bob, room, "one");
  assert.deepEqual(await info(ann, room), [null, 0]); // first visit: nothing counts as missed
  assert.deepEqual(await been(ann), []);
  ok(await ann.db.rpc("read_room", { p_room: room, p_last: first }));
  await say(ann, room, "mine doesn't count");
  await say(bob, room, "two"); const last = await say(cat, room, "three");
  assert.deepEqual(await info(ann, room), [first, 2]);
  ok(await ann.db.rpc("read_room", { p_room: other, p_last: 5 }));
  assert.deepEqual(await been(ann), [[room, 2], [other, 0]]); // something new comes first
  ok(await ann.db.rpc("block_author", { p_message: last }));
  assert.deepEqual(await info(ann, room), [first, 1]);
  ok(await ann.db.rpc("read_room", { p_room: room, p_last: 2 ** 52 })); // a made-up number stops at the newest
  assert.deepEqual(await info(ann, room), [last, 0]);
  ok(await ann.db.rpc("read_room", { p_room: room, p_last: first }));
  assert.deepEqual(await info(ann, room), [last, 0]);
  await say(bob, room, "four");
  assert.deepEqual(await info(ann, room), [last, 1]);
  ok(await boss.db.rpc("mod_room", { p_room: room, p_action: "close" }));
  assert.deepEqual(await been(ann), [[other, 0]]);
});
test("only from inside, only yours, and it goes with the account", async () => {
  const room = await open(3), dan = await person("dan");
  await fails(dan.db.rpc("read_room", { p_room: room, p_last: 1 }), "blocked");
  assert.ok((await visitor().rpc("rooms_been")).error);
  assert.ok((await ann.db.from("room_reads").select("last_id")).error);
  ok(await dan.db.rpc("accept_warning", { p_room: room }));
  ok(await dan.db.rpc("read_room", { p_room: room, p_last: 1 }));
  assert.equal(ok(await dan.db.rpc("my_data")).rooms_you_have_read.length, 1);
  const { username } = ok(await admin.from("profiles").select("username").eq("id", dan.id).single());
  ok(await admin.rpc("delete_account", { p_user: dan.id, p_username: username }));
  assert.equal(ok(await admin.from("room_reads").select("room_id").eq("user_id", dan.id)).length, 0);
});
