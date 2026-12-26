// A full room mustn't use up the online service's allowance: 100 updates a second, counted once for each person who gets one.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import { admin, ok, person } from "./helpers.mjs";

const base = 200_000_000 + Math.floor(Math.random() * 700_000_000);
const sql = (input) => execFileSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input }).trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ann, boss, crowd, n = 0;
async function open(here) {
  const film = base + ++n;
  ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: film, p_name: "Film", p_poster: null, p_year: 2026 }));
  const id = ok(await boss.db.rpc("open_room", { p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null }));
  ok(await ann.db.rpc("accept_warning", { p_room: id }));
  sql(`insert into public.room_warnings (room_id, user_id) select ${id}, x::uuid from unnest('{${crowd.slice(0, here).map((p) => p.id)}}'::text[]) x;
    insert into private.room_presence (room_id, user_id) select ${id}, x::uuid from unnest('{${crowd.slice(0, here).map((p) => p.id)}}'::text[]) x;`);
  const [message, other] = [1, 2].map((k) => Number(sql(`insert into public.messages (room_id, user_id, body) values (${id}, '${crowd[k].id}', 'line ${k}') returning id;`)));
  return { id, message, other };
}
const news = (room) => { const t = sql(`select payload - 'id' from realtime.messages where topic = 'room:${room}' and event = 'news' order by inserted_at;`); return t ? t.split("\n").map((l) => JSON.parse(l)) : []; };
const react = (who, message) => admin.rpc("react", { p_user: who.id, p_message: message, p_emoji: "🔥", p_on: true }).then(ok);
before(async () => {
  [ann, boss, crowd] = await Promise.all([person("ann"), person("boss"), Promise.all(Array.from({ length: 50 }, (_, i) => person(`c${i}`, { signIn: false })))]);
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
});

test("50 people reacting and coming in for 6 seconds is a few updates, and the last one has everything", { timeout: 40_000 }, async () => {
  const { id, message, other } = await open(49), t = Date.now();
  for (let i = 0; i < 49; i++) { // everyone reacts to both, spread out
    await Promise.all([react(crowd[i], message), react(crowd[i], other)]);
    if (i % 5 === 0) ok(await ann.db.rpc("typing", { p_room: id, p_tab: "abcd1234" }));
    await wait(Math.max(0, t + i * 125 - Date.now()));
  }
  const took = (Date.now() - t) / 1000, sent = news(id).length, most = Math.ceil(took / 2.4) + 1;
  assert.ok(sent >= 2 && sent <= most, `${sent} in ${took} seconds, and at most ${most} were meant`);
  console.log(`98 reactions in ${took.toFixed(1)} seconds went out as ${sent} updates: ${Math.round((sent * 50) / took)} a second for the service, instead of ${Math.round((98 * 50) / took)}`);
  await wait(2600);
  ok(await ann.db.rpc("room_info", { p_room: id })); // the next page to ask sends what was left
  const all = news(id), counts = new Map(all.flatMap((x) => x.messages ?? []).map((m) => [m.id, m.reactions["🔥"]]));
  assert.deepEqual([counts.get(message), counts.get(other)], [49, 49]);
  assert.equal(all.at(-1).people, 50);
  assert.ok(all.every((x) => !x.typing)); // too many people for that to mean anything
});
test("in a small room everything is sent at once", async () => {
  const { id, message } = await open(5);
  ok(await ann.db.rpc("room_info", { p_room: id }));
  for (let i = 0; i < 4; i++) await react(crowd[i], message);
  ok(await ann.db.rpc("typing", { p_room: id, p_tab: "abcd1234" }));
  const all = news(id);
  assert.equal(all.length, 6);
  assert.deepEqual(all.map((x) => x.people ?? x.messages?.[0].reactions["🔥"] ?? x.typing[0]), [6, 1, 2, 3, 4, "abcd1234"]);
});
test("a message removed before its reactions went out isn't mentioned", async () => {
  const { id, message, other } = await open(30);
  await react(crowd[0], other);
  await react(crowd[1], message);
  sql(`update public.messages set status = 'removed' where id = ${message};`);
  await wait(1700);
  ok(await ann.db.rpc("room_info", { p_room: id }));
  assert.ok(!JSON.stringify(news(id)).includes(`"id":${message},`));
});
