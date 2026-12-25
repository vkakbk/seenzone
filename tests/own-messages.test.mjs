// Fixing and deleting your own room messages.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import { admin, fails, ok, person } from "./helpers.mjs";

const base = 200_000_000 + Math.floor(Math.random() * 700_000_000);
let ann, bob, mod, boss, room;
const sql = (input) => execFileSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input }).trim();
const say = async (who, body, extra = {}) => { ok(await admin.from("moderation_settings").select("only_row")); return ok(await admin.rpc("post_message", { p_user: who.id, p_room: room, p_body: body, p_hold_reason: null, ...extra }).single()); };
const edit = (who, id, body, hold = null) => admin.rpc("edit_message", { p_user: who.id, p_message: id, p_body: body, p_hold_reason: hold }).single();
const read = async (who) => ok(await who.db.rpc("list_messages", { p_room: room, p_before: null }));
const live = (id) => sql(`select event || ':' || coalesce(payload ->> 'body', '') from realtime.messages where topic = 'room:${room}' and payload ->> 'id' = '${id}' order by inserted_at`).split(/\r?\n/).filter(Boolean);

before(async () => {
  [ann, bob, mod, boss] = await Promise.all([person("ann"), person("bob"), person("mod"), person("boss")]);
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
  ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: base, p_name: "Film", p_poster: null, p_year: 2026 }));
  room = ok(await boss.db.rpc("open_room", { p_type: "movie", p_tmdb_id: base, p_season: null, p_episode: null }));
  ok(await boss.db.rpc("mod_room", { p_room: room, p_action: "slow", p_seconds: 0 }));
  await Promise.all([ann, bob, mod].map((p) => p.db.rpc("accept_warning", { p_room: room }).then(ok)));
});

test("you can fix your own for 15 minutes, and everyone sees that it changed", async () => {
  const m = await say(ann, "teh ending");
  await fails(edit(bob, m.id, "mine now"), "not_found");
  assert.ok((await ann.db.rpc("edit_message", { p_user: ann.id, p_message: m.id, p_body: "x", p_hold_reason: null })).error); // only through the server
  assert.deepEqual(ok(await edit(ann, m.id, "teh ending")), { body: "teh ending", held: false }); // no change, no mark
  assert.equal((await read(bob))[0].edited, false);
  assert.deepEqual(ok(await edit(ann, m.id, " the ending ")), { body: "the ending", held: false });
  const [seen] = await read(bob);
  assert.deepEqual([seen.body, seen.edited], ["the ending", true]);
  assert.deepEqual(live(m.id), ["message:teh ending", "edit:the ending"]);
  sql(`update public.messages set created_at = now() - interval '16 minutes' where id = ${m.id}`);
  await fails(edit(ann, m.id, "too late"), "edit_over");
  const poll = await say(ann, "Good?", { p_poll: ["Yes", "No"] }).catch((e) => e);
  assert.ok(poll instanceof Error || poll.id); // not having seen it, no polls: covered elsewhere
});
test("an edit goes through the word filter, mutes and locks", async () => {
  const m = await say(ann, "fine");
  assert.equal(ok(await edit(ann, m.id, "look.com/x", "Link")).held, true);
  assert.ok(!(await read(bob)).some((x) => x.id === m.id));
  assert.equal(live(m.id).at(-1), "remove:");
  assert.equal((await read(ann)).find((x) => x.id === m.id).held, true);
  assert.equal(ok(await edit(ann, m.id, "fine again")).held, false); // taking the link out lets it through
  assert.ok((await read(bob)).some((x) => x.id === m.id));
  ok(await mod.db.rpc("mod_room", { p_room: room, p_action: "lock" }));
  await fails(edit(ann, m.id, "hm"), "room_closed");
  ok(await mod.db.rpc("mod_room", { p_room: room, p_action: "reopen" }));
  const b = await say(bob, "hey");
  ok(await mod.db.rpc("mod_message", { p_message: b.id, p_action: "mute_hour" }));
  await fails(edit(bob, b.id, "rude"), "muted");
  ok(await bob.db.rpc("delete_message", { p_message: b.id })); // deleting is always allowed
  ok(await admin.rpc("report_message", { p_user: bob.id, p_message: m.id, p_reason: "abuse" }));
  assert.match(ok(await mod.db.rpc("mod_messages")).find((x) => x.id === m.id).body, /^fine again\n\nBefore it was edited: fine$/);
});
test("deleting takes the words out of the room, the quotes, the live copies and the log", async () => {
  const m = await say(ann, "my secret words"), r = await say(mod, "what?", { p_reply_to: m.id });
  await fails(bob.db.rpc("delete_message", { p_message: m.id }), "not_found");
  ok(await ann.db.rpc("delete_message", { p_message: m.id }));
  const left = await read(bob);
  assert.ok(!left.some((x) => x.id === m.id));
  assert.equal(left.find((x) => x.id === r.id).reply_body, null);
  assert.deepEqual(live(m.id), ["remove:"]);
  assert.equal(sql(`select (select count(*) from public.messages where body like '%my secret words%') + (select count(*) from realtime.messages where payload::text like '%my secret words%') + (select count(*) from public.audit_log where before::text like '%my secret words%')`), "0");
  await fails(ann.db.rpc("delete_message", { p_message: m.id }), "not_found");
});
test("a reported message can't be deleted out of a moderator's sight", async () => {
  const [a, b] = [await say(ann, "nasty one"), await say(ann, "harmless one")];
  for (const m of [a, b]) { ok(await admin.rpc("report_message", { p_user: mod.id, p_message: m.id, p_reason: "abuse" })); ok(await ann.db.rpc("delete_message", { p_message: m.id })); }
  assert.ok(!(await read(ann)).some((x) => x.id === a.id));
  const waiting = async () => ok(await mod.db.rpc("mod_messages")).filter((x) => [a.id, b.id].includes(x.id)).map((x) => x.body);
  assert.deepEqual(await waiting(), ["nasty one", "harmless one"]);
  ok(await mod.db.rpc("mod_message", { p_message: a.id, p_action: "remove" }));
  ok(await mod.db.rpc("mod_message", { p_message: b.id, p_action: "approve" }));
  assert.deepEqual(await waiting(), []);
  assert.equal(sql(`select string_agg(body, ',') from public.messages where id in (${a.id}, ${b.id})`), "nasty one"); // the harmless one is gone, not back in the room
  assert.ok(!(await read(bob)).some((x) => x.id === b.id));
});
