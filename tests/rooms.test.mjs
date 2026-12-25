// Act 3's finish line: one room survives 50 people typing at once.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const base = 200_000_000 + Math.floor(Math.random() * 700_000_000);
let next = 0;
let ann, bob, mod, boss;
const open = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const see = (user, id) => admin.rpc("mark_seen", { p_user: user, p_type: "movie", p_tmdb_id: id, p_name: "Film", p_poster: null, p_year: 2026, p_season: null, p_episodes: null });
const ask = (user, id) => admin.rpc("ask_for_room", { p_user: user, p_type: "movie", p_tmdb_id: id, p_season: null, p_episode: null }).single();
const say = (user, room, body, hold = null) => admin.rpc("post_message", { p_user: user, p_room: room, p_body: body, p_hold_reason: hold }).single();
const read = async (db, room) => ok(await db.rpc("list_messages", { p_room: room, p_before: null }));
const crowd = (name, n, opts) => Promise.all(Array.from({ length: n }, (_, i) => person(`${name}${i}`, opts)));
/** Opens a room for a new made-up film and lets these people in. */
async function room(...people) {
  const film = base + ++next;
  ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: film, p_name: "Film", p_poster: null, p_year: 2026 }));
  const id = ok(await boss.db.rpc("open_room", { p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null }));
  await Promise.all(people.map((p) => p.db.rpc("accept_warning", { p_room: id }).then(ok)));
  return { id, film };
}
/** Listens like a browser does. */
function listen(who, id, got, events = ["message", "remove", "room"]) {
  return new Promise((resolve) => {
    const channel = who.db.channel(`room:${id}`, { config: { private: true } });
    for (const event of events) channel.on("broadcast", { event }, (m) => got.push({ event, at: Date.now(), ...m.payload }));
    channel.subscribe((status) => { if (status !== "CLOSED") resolve(status); });
    open.push(who.db);
  });
}

before(async () => {
  [ann, bob, mod, boss] = await Promise.all([person("ann"), person("bob"), person("mod"), person("boss")]);
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
});
after(() => Promise.all(open.map((db) => db.removeAllChannels().then(() => db.realtime.disconnect()))));

test("a room opens itself at the tenth ask, and only for people who've seen it", async () => {
  const film = base + ++next;
  const fans = await crowd("asker", 10, { signIn: false });
  await fails(ask(fans[0].id, film), "not_seen");
  await Promise.all(fans.map((f) => see(f.id, film).then(ok)));
  assert.equal(ok(await ask(fans[0].id, film)).opened, false);
  assert.equal(ok(await ask(fans[0].id, film)).opened, false); // asking twice counts once
  const rest = await Promise.all(fans.slice(1).map((f) => ask(f.id, film).then(ok)));
  assert.equal(rest.filter((r) => r.opened).length, 1);
  const [state] = ok(await visitor().rpc("room_states", { p_type: "movie", p_tmdb_id: film, p_season: null }));
  assert.deepEqual([state.state, state.asks], ["open", 10]);
});
test("only a superadmin can open one directly", async () => {
  const film = base + ++next;
  ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: film, p_name: "Film", p_poster: null, p_year: 2026 }));
  const args = { p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null };
  await fails(bob.db.rpc("open_room", args), "blocked");
  await fails(mod.db.rpc("open_room", args), "blocked");
  assert.ok(ok(await boss.db.rpc("open_room", args)));
});
test("spoiler gate: no reading, listening or posting before accepting, unless you've seen it", async () => {
  const { id, film } = await room(ann);
  ok(await say(ann.id, id, "the butler did it"));
  assert.deepEqual(await read(bob.db, id), []);
  await fails(say(bob.id, id, "hi"), "blocked");
  assert.equal(await listen(bob, id, []), "CHANNEL_ERROR");
  ok(await see(bob.id, film));
  assert.equal((await read(bob.db, id)).length, 1);
  assert.ok((await visitor().rpc("list_messages", { p_room: id, p_before: null })).error);
});
test("nobody can go around the server or fake a broadcast", async () => {
  const { id } = await room(ann, bob);
  for (const call of [
    bob.db.rpc("post_message", { p_user: ann.id, p_room: id, p_body: "fake", p_hold_reason: null }),
    bob.db.rpc("ensure_title", { p_type: "movie", p_tmdb_id: 1, p_name: "x", p_poster: null, p_year: 1 }),
    bob.db.from("messages").select("body"), bob.db.from("mutes").select("id"), bob.db.from("room_asks").select("user_id"),
  ]) assert.ok((await call).error);
  await fails(bob.db.rpc("mod_message", { p_message: 1, p_action: "remove" }), "blocked");
  await fails(bob.db.rpc("mod_room", { p_room: id, p_action: "close" }), "blocked");
  await fails(mod.db.rpc("switch_rooms", { p_on: false }), "blocked");
  const got = [];
  assert.equal(await listen(ann, id, got), "SUBSCRIBED");
  const channel = bob.db.channel(`room:${id}`, { config: { private: true } });
  await new Promise((r) => channel.subscribe(r)); open.push(bob.db);
  await channel.send({ type: "broadcast", event: "message", payload: { id: 1, username: "mod", body: "fake" } });
  await wait(800);
  assert.deepEqual(got, []);
});
test("slow mode, mutes and link rules", async () => {
  const [fresh, chatty] = await Promise.all([person("newbie", { age: 0 }), person("chatty")]);
  const { id } = await room(fresh, chatty);
  await fails(say(fresh.id, id, "x.com/y", "Link"), "no_links_yet");
  const both = await Promise.all([say(chatty.id, id, "one"), say(chatty.id, id, "two")]);
  assert.deepEqual(both.map((r) => r.error?.message ?? "ok").sort(), ["ok", "slow_mode"]);
  const message = both.find((r) => !r.error).data.id;
  ok(await mod.db.rpc("mod_message", { p_message: message, p_action: "mute_hour" }));
  await wait(2100);
  await fails(say(chatty.id, id, "three"), "muted");
});
test("held messages wait; removed ones vanish live; reports reach the queue", async () => {
  const { id } = await room(ann, bob);
  const got = [];
  assert.equal(await listen(ann, id, got), "SUBSCRIBED");
  const held = ok(await say(bob.id, id, "look at this", "Link"));
  assert.equal(held.held, true);
  assert.equal((await read(ann.db, id)).length, 0);
  assert.equal((await read(bob.db, id))[0].held, true);
  ok(await mod.db.rpc("mod_message", { p_message: held.id, p_action: "approve" }));
  ok(await admin.rpc("report_message", { p_user: ann.id, p_message: held.id, p_reason: "spam" }));
  assert.deepEqual(ok(await mod.db.rpc("mod_messages")).find((m) => m.id === held.id).reasons, ["spam"]);
  ok(await mod.db.rpc("mod_message", { p_message: held.id, p_action: "remove" }));
  await wait(800);
  assert.deepEqual(got.map((g) => [g.event, g.id]), [["message", held.id], ["remove", held.id]]);
  assert.equal((await read(bob.db, id)).length, 0);
});
test("blocking someone hides them from you only", async () => {
  const { id } = await room(ann, bob, mod);
  const m = ok(await say(bob.id, id, "annoying"));
  ok(await ann.db.rpc("block_author", { p_message: m.id }));
  assert.equal((await read(ann.db, id)).length, 0);
  assert.equal((await read(mod.db, id)).length, 1);
  const { username } = ok(await admin.from("profiles").select("username").eq("id", bob.id).single());
  ok(await ann.db.rpc("unblock", { p_username: username }));
  assert.equal((await read(ann.db, id)).length, 1);
});
test("lock stops talk, closing hides everything, both undo", async () => {
  const { id } = await room(ann);
  ok(await say(ann.id, id, "hello"));
  const act = (p_action) => mod.db.rpc("mod_room", { p_room: id, p_action }).then(ok);
  await act("lock");
  await fails(say(ann.id, id, "again"), "room_closed");
  assert.equal((await read(ann.db, id)).length, 1);
  await act("close");
  assert.equal((await read(ann.db, id)).length, 0);
  await act("reopen");
  assert.equal((await read(ann.db, id)).length, 1);
});
test("rooms go quiet, count afresh, reopen; the main switch hides them all", async () => {
  const { id, film } = await room(ann);
  ok(await see(ann.id, film));
  // Time travel needs direct database access, and is rolled back so nothing else notices.
  const ask = `select 'asked ' || opened from public.ask_for_room('${ann.id}', 'movie', ${film}, null, null)`;
  const state = `select private.room_state(r) || ' ' || (select asks from public.room_states('movie', ${film}, null)) from public.rooms r where id = ${id}`;
  const out = execFileSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-AtqX", "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input: `begin;
    update public.rooms set opened_at = now() - interval '80 hours' where id = ${id}; ${state};
    ${ask}; ${state};
    update public.moderation_settings set asks_to_open = 1; ${ask}; ${state};
    update public.moderation_settings set rooms_enabled = false; ${state}; select coalesce(public.asks_needed()::text, 'off'); rollback;` });
  assert.deepEqual(out.trim().split(/\r?\n/), ["quiet 0", "asked false", "quiet 1", "asked true", "open 1", "closed 1", "off"]);
});
test("FINISH LINE: 50 people talk at once and everyone gets every message", { timeout: 60_000 }, async () => {
  const people = await crowd("p", 50);
  const { id } = await room(...people);
  const inboxes = people.map(() => []);
  const states = await Promise.all(people.map((p, i) => listen(p, id, inboxes[i])));
  assert.deepEqual([...new Set(states)], ["SUBSCRIBED"]);

  const sent = new Map(), slow = [];
  for (let round = 0; round < 3; round++) {
    const start = Date.now();
    await Promise.all(people.map(async (p, i) => {
      const t = Date.now();
      const m = ok(await say(p.id, id, `round ${round} from ${i}`));
      sent.set(m.id, t); slow.push(Date.now() - t);
    }));
    await wait(Math.max(0, 2200 - (Date.now() - start)));
  }
  await wait(1500);
  assert.equal(sent.size, 150);
  const delays = [];
  let missed = 0;
  for (const inbox of inboxes) {
    const ids = new Set(inbox.filter((m) => m.event === "message").map((m) => m.id));
    missed += [...sent.keys()].filter((k) => !ids.has(k)).length;
    for (const m of inbox) if (sent.has(m.id)) delays.push(m.at - sent.get(m.id));
  }
  const at = (list, q) => list.sort((x, y) => x - y)[Math.floor(list.length * q)];
  console.log(`delivered ${delays.length} of 7500; to post: median ${at(slow, 0.5)}ms, slowest 5% over ${at(slow, 0.95)}ms; to arrive: median ${at(delays, 0.5)}ms, slowest 5% over ${at(delays, 0.95)}ms`);
  assert.equal(missed, 0);
  assert.equal((await read(people[0].db, id)).length, 50); // the latest page, for anyone arriving late
});
test("trending counts people before messages, and visitors can see it", async () => {
  const [loud, busy] = [await room(ann, bob), await room(ann, bob, mod)];
  const pause = () => admin.from("moderation_settings").select("only_row"); // keeps the calls in order
  ok(await boss.db.rpc("mod_room", { p_room: loud.id, p_action: "slow", p_seconds: 0 }));
  for (let i = 0; i < 4; i++) { ok(await say(ann.id, loud.id, `line ${i}`)); await pause(); }
  ok(await say(ann.id, busy.id, "hello"));
  ok(await say(bob.id, busy.id, "hi"));
  ok(await say(mod.id, busy.id, "held one", "Link"));
  const rows = ok(await visitor().rpc("open_rooms"));
  const at = (r) => rows.findIndex((x) => x.id === r.id);
  assert.deepEqual([rows[at(busy)].people_today, rows[at(busy)].messages_today], [2, 2]); // the held one doesn't count
  assert.deepEqual([rows[at(loud)].people_today, rows[at(loud)].messages_today], [1, 4]);
  assert.ok(at(busy) < at(loud));
  const [state] = ok(await visitor().rpc("film_rooms", { p_ids: [busy.film, 1] }));
  assert.deepEqual([state.tmdb_id, state.room_id, state.state], [busy.film, busy.id, "open"]);
});

test("reactions: one of each per person, only from people in the room, sent live as numbers", async () => {
  const [cat, dan] = await Promise.all([person("cat"), person("dan")]);
  const { id } = await room(cat, dan);
  const m = ok(await say(cat.id, id, "what a twist"));
  const got = [];
  assert.equal(await listen(dan, id, got, ["reaction"]), "SUBSCRIBED");
  const react = (who, emoji, on = true, message = m.id) => admin.rpc("react", { p_user: who.id, p_message: message, p_emoji: emoji, p_on: on });
  assert.deepEqual(ok(await react(cat, "🔥")), { "🔥": 1 });
  assert.deepEqual(ok(await react(cat, "🔥")), { "🔥": 1 });
  assert.deepEqual(ok(await react(dan, "🔥")), { "🔥": 2 });
  assert.deepEqual(ok(await react(cat, "🔥", false)), { "🔥": 1 });
  await fails(react(cat, "💩"), "not_found");
  await fails(react(ann, "🔥"), "blocked"); // never came in
  assert.ok((await cat.db.rpc("react", { p_user: dan.id, p_message: m.id, p_emoji: "🔥", p_on: true })).error);
  const [seen] = await read(dan.db, id);
  assert.deepEqual([seen.reactions, seen.my_reactions], [{ "🔥": 1 }, ["🔥"]]);
  await wait(500);
  assert.deepEqual(got.at(-1).reactions, { "🔥": 1 });
  assert.ok(!JSON.stringify(got).includes(dan.id));
  ok(await mod.db.rpc("mod_message", { p_message: m.id, p_action: "remove" }));
  await fails(react(dan, "🔥"), "not_found");
});

test("replies quote the message until it's removed, blocked or erased, and stay in their room", async () => {
  const [cat, dan] = await Promise.all([person("cat2"), person("dan2")]);
  const { id } = await room(cat, dan), other = await room(cat, dan);
  const reply = (who, to, where = id) => admin.rpc("post_message", { p_user: who.id, p_room: where, p_body: "agreed", p_hold_reason: null, p_reply_to: to }).single();
  const first = ok(await say(cat.id, id, "the ending was a dream"));
  await fails(reply(dan, first.id, other.id), "reply_gone");
  const back = ok(await reply(dan, first.id));
  const quote = async (db) => { const m = (await read(db, id)).find((x) => x.id === back.id); return [m.reply_to, m.reply_body]; };
  assert.deepEqual(await quote(cat.db), [first.id, "the ending was a dream"]);
  // Somebody who blocked the first person doesn't get their words through a reply
  const eve = await person("eve2");
  ok(await eve.db.rpc("accept_warning", { p_room: id }));
  ok(await eve.db.rpc("block_author", { p_message: first.id }));
  assert.deepEqual(await quote(eve.db), [first.id, null]);
  const { username } = ok(await admin.from("profiles").select("username").eq("id", cat.id).single());
  ok(await admin.rpc("react", { p_user: cat.id, p_message: back.id, p_emoji: "👍", p_on: true }));
  ok(await admin.rpc("delete_account", { p_user: cat.id, p_username: username }));
  assert.deepEqual(await quote(dan.db), [first.id, null]);
  assert.deepEqual((await read(dan.db, id))[0].reactions, {});
});

test("the count of people in a room is made on the server, once each", async () => {
  const [cat, dan] = await Promise.all([person("cat3"), person("dan3")]);
  const { id } = await room(cat, dan);
  const info = async (who) => ok(await who.db.rpc("room_info", { p_room: id }))[0].people_here;
  assert.equal(await info(cat), 1);
  assert.equal(await info(cat), 1);
  assert.equal(await info(dan), 2);
  assert.equal(await info(ann), 2); // still at the door, so not counted
});
