// Watching together: the countdown, the shared clock and the minute on messages.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const base = 200_000_000 + Math.floor(Math.random() * 700_000_000);
const sql = (input) => execFileSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input }).trim();
let ann, bob, mod, boss, n = 0;
async function open() {
  const film = base + ++n;
  ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: film, p_name: "Film", p_poster: null, p_year: 2026 }));
  const id = ok(await boss.db.rpc("open_room", { p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null }));
  ok(await boss.db.rpc("mod_room", { p_room: id, p_action: "slow", p_seconds: 0 }));
  await Promise.all([ann, bob, mod].map((p) => p.db.rpc("accept_warning", { p_room: id }).then(ok)));
  return id;
}
const start = (who, room, wait = 120, minutes = 100) => admin.rpc("start_showing", { p_user: who.id, p_room: room, p_wait: wait, p_minutes: minutes });
const steer = (who, id, action) => who.db.rpc("steer_showing", { p_showing: id, p_action: action });
const join = (who, id, on = true) => who.db.rpc("join_showing", { p_showing: id, p_on: on });
const shown = async (who, room) => ok(await who.db.rpc("room_info", { p_room: room }))[0].showing;
const say = async (who, room) => { await admin.from("moderation_settings").select("only_row"); return ok(await admin.rpc("post_message", { p_user: who.id, p_room: room, p_body: "whoa", p_hold_reason: null }).single()).minute; };
const move = (id, minutes) => sql(`update public.showings set starts_at = now() - interval '${minutes} minutes' where id = ${id}`);

before(async () => {
  [ann, bob, mod, boss] = await Promise.all([person("ann"), person("bob"), person("mod"), person("boss")]);
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
});

test("one countdown a room, and only people who are in get the minute on their messages", async () => {
  const room = await open();
  const both = await Promise.all([start(ann, room), start(bob, room)]);
  assert.deepEqual(both.map((r) => r.error?.message ?? "ok").sort(), ["ok", "showing_on"]);
  const s = both.find((r) => !r.error).data, [lead, other] = both[0].error ? [bob, ann] : [ann, bob];
  assert.deepEqual([(await shown(lead, room)).joined, (await shown(other, room)).joined, s.people], [true, false, 1]);
  assert.equal(await say(lead, room), null); // still counting down
  await fails(steer(lead, s.id, "pause"), "not_found");
  move(s.id, 42.5);
  assert.deepEqual([await say(lead, room), await say(other, room)], [42, null]);
  assert.equal(ok(await join(other, s.id)).people, 2);
  assert.equal(await say(other, room), 42);
  assert.deepEqual(ok(await other.db.rpc("list_messages", { p_room: room, p_before: null })).map((m) => m.minute), [42, null, 42, null]);
  assert.equal(ok(await visitor().rpc("showings_on")).find((x) => x.room_id === room).people, 2);
  assert.equal(ok(await join(other, s.id, false)).people, 1);
  move(s.id, 101);
  assert.equal(await say(lead, room), null); // credits
  assert.ok(await shown(lead, room));
  move(s.id, 116);
  assert.equal(await shown(lead, room), null); // over by itself
  await fails(join(other, s.id), "not_found");
});
test("whoever started it can pause, carry on and end it; so can a moderator, and nobody else", async () => {
  const room = await open(), s = ok(await start(ann, room));
  ok(await join(bob, s.id));
  move(s.id, 30);
  await fails(steer(bob, s.id, "pause"), "blocked");
  ok(await steer(ann, s.id, "pause"));
  await fails(steer(ann, s.id, "pause"), "not_found");
  sql(`update public.showings set paused_at = paused_at - interval '10 minutes', starts_at = starts_at - interval '10 minutes' where id = ${s.id}`);
  assert.equal(await say(ann, room), 30); // stands still
  ok(await steer(ann, s.id, "resume"));
  assert.equal(await say(ann, room), 30); // picks up where it stopped
  assert.equal(ok(await steer(mod, s.id, "end")), null);
  assert.equal(await shown(ann, room), null);
  ok(await start(bob, room)); // now somebody else can
});
test("typing: people in the room only, once every few seconds, and never a name", async () => {
  const room = await open(), typing = (who, tab = "abcd1234") => who.db.rpc("typing", { p_room: room, p_tab: tab }), out = await person("away");
  await fails(typing(out), "blocked");
  await fails(typing(ann, "ann is here"), "not_found");
  ok(await typing(ann)); // hasn't opened it, so nothing is sent
  await shown(ann, room);
  ok(await typing(ann)); ok(await typing(ann, "efgh5678"));
  const sent = () => sql(`select string_agg((payload - 'id')::text, ',' order by inserted_at) from realtime.messages where topic = 'room:${room}' and event = 'news' and payload ? 'typing'`);
  assert.equal(sent(), '{"typing": ["abcd1234"]}');
  ok(await admin.rpc("post_message", { p_user: ann.id, p_room: room, p_body: "there", p_hold_reason: null }).single());
  assert.equal(sql(`select typed_at is null from private.room_presence where room_id = ${room} and user_id = '${ann.id}'`), "t"); // said, so no longer typing
});
test("the usual doors: outsiders, mutes, locked rooms, odd waits and too many", async () => {
  const room = await open(), out = await person("out");
  await fails(start(out, room), "blocked");
  await fails(start(ann, room, 5), "not_found");
  assert.ok((await ann.db.rpc("start_showing", { p_user: ann.id, p_room: room, p_wait: 60, p_minutes: 5 })).error);
  const s = ok(await start(ann, room));
  await fails(join(out, s.id), "blocked");
  ok(await mod.db.rpc("mod_room", { p_room: room, p_action: "lock" }));
  await fails(join(bob, s.id), "room_closed");
  assert.equal(ok(await visitor().rpc("showings_on")).some((x) => x.room_id === room), false);
  ok(await mod.db.rpc("mod_room", { p_room: room, p_action: "reopen" }));
  assert.equal(ok(await ann.db.rpc("my_data")).watching_together.length > 0, true);
  const { username } = ok(await admin.from("profiles").select("username").eq("id", ann.id).single());
  ok(await admin.rpc("delete_account", { p_user: ann.id, p_username: username }));
  const left = await shown(bob, room);
  assert.deepEqual([left.by, left.people], [null, 0]);
});
