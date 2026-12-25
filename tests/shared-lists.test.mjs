// Lists more than one person can add to.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const BASE = 810_000_000 + Math.floor(Math.random() * 80_000_000);
const nameOf = async (p) => ok(await admin.from("profiles").select("username").eq("id", p.id).single()).username;
const save = (p, x) => admin.rpc("save_list", { p_user: p.id, p_id: null, p_name: "Rainy nights", p_about: "", p_public: false, p_hold_reason: null, ...x });
const put = (p, id, n, on = true) => admin.rpc("put_on_list", { p_user: p.id, p_id: id, p_type: "movie", p_tmdb_id: BASE + n, p_on: on });
const move = (p, id, n, to) => admin.rpc("move_on_list", { p_user: p.id, p_id: id, p_type: "movie", p_tmdb_id: BASE + n, p_to: to });
const invite = (p, id, name, on = true, hold = null) => admin.rpc("invite_to_list", { p_user: p.id, p_id: id, p_username: name, p_on: on, p_hold_reason: hold });
const answer = (p, id, yes = true) => admin.rpc("answer_list_invite", { p_user: p.id, p_id: id, p_yes: yes });
const get = async (p, id) => ok(await p.rpc("get_list", { p_id: id }));
const bell = async (p) => ok(await p.db.rpc("my_bell")).map((n) => [n.kind, n.who, n.room_id]);
const friends = async (a, b) => { for (const [x, y] of [[a, b], [b, a]]) ok(await admin.rpc("set_follow", { p_user: x.id, p_username: y.name, p_on: true })); };
const people = async (...names) => { const all = await Promise.all(names.map((n) => person(n))); for (const p of all) p.name = await nameOf(p); return all; };
let mod;
before(async () => {
  [mod] = await people("slmod");
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
  for (const n of [1, 2, 3]) ok(await admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: BASE + n, p_name: `Rainy ${n}`, p_poster: null, p_year: 2020 }));
});

test("invite a friend, who sees it, joins, adds and moves, but can't rename, invite or delete", async () => {
  const [a, b, c] = await people("sla", "slb", "slc");
  const id = ok(await save(a));
  ok(await put(a, id, 1));
  await fails(invite(a, id, b.name), "not_mutual");
  await friends(a, b);
  await fails(invite(b, id, a.name), "not_found");
  await fails(invite(a, id, a.name), "not_found");
  await fails(invite(a, id, b.name, true, "Link"), "list_words");
  assert.equal(await get(b.db, id), null);
  ok(await invite(a, id, b.name)); ok(await invite(a, id, b.name));
  assert.deepEqual((await bell(b)).filter(([k]) => k === "list_invite"), [["list_invite", a.name, id]]);
  assert.equal((await get(b.db, id)).role, "invited");
  assert.deepEqual((await get(b.db, id)).people, []); // others who were asked aren't shown
  assert.equal((await get(a.db, id)).people[0].joined, false);
  await fails(put(b, id, 2), "not_found");
  ok(await answer(b, id)); ok(await answer(b, id));
  assert.deepEqual((await bell(a)).filter(([k]) => k === "list_join"), [["list_join", b.name, id]]);
  assert.equal((await bell(b)).some(([k]) => k === "list_invite"), false);
  ok(await put(b, id, 2)); ok(await move(b, id, 2, "up"));
  assert.deepEqual((await get(a.db, id)).items.map((i) => [i.name, i.by]), [["Rainy 2", b.name], ["Rainy 1", a.name]]);
  ok(await put(b, id, 1, false));
  await fails(save(b, { p_id: id, p_name: "Mine now" }), "not_found");
  await fails(admin.rpc("delete_list", { p_user: b.id, p_id: id }), "not_found");
  await friends(b, c);
  await fails(invite(b, id, c.name), "not_found");
  // It's with both their lists, and on nobody's profile
  assert.deepEqual(ok(await b.db.rpc("lists_of", { p_username: b.name })).map((l) => [l.id, l.by, l.invited]), [[id, a.name, false]]);
  assert.deepEqual(ok(await a.db.rpc("lists_of", { p_username: b.name })), []);
  assert.deepEqual(ok(await b.db.rpc("lists_for", { p_type: "movie", p_tmdb_id: BASE + 2 })).map((l) => [l.id, l.has]), [[id, true]]);
  assert.deepEqual(ok(await b.db.rpc("my_data")).lists_you_share.map((l) => [l.by, l.you_added]), [[a.name, ["Rainy 2"]]]);
  // Everyone else stays out
  for (const who of [c.db, visitor(), mod.db]) assert.equal(await get(who, id), null);
  await fails(put(c, id, 3), "not_found"); await fails(move(c, id, 2, "up"), "not_found"); await fails(answer(c, id), "not_found");
  for (const who of [visitor(), b.db]) { assert.ok((await who.rpc("invite_to_list", { p_user: a.id, p_id: id, p_username: c.name, p_on: true, p_hold_reason: null })).error); assert.ok((await who.rpc("answer_list_invite", { p_user: b.id, p_id: id, p_yes: true })).error); }
  assert.ok((await b.db.from("list_members").select("*")).error);
  // Leaving
  ok(await answer(b, id, false));
  assert.equal(await get(b.db, id), null);
  await fails(put(b, id, 3), "not_found");
});

test("a shared list's words are checked, friends can report it, and removing or blocking shuts it", async () => {
  const [a, b, c] = await people("sld", "sle", "slf");
  await friends(a, b); await friends(a, c);
  const id = ok(await save(a));
  ok(await invite(a, id, b.name)); ok(await answer(b, id)); ok(await invite(a, id, c.name));
  ok(await admin.rpc("report_list", { p_user: b.id, p_id: id, p_reason: "abuse", p_details: "" }));
  assert.ok(ok(await mod.db.rpc("mod_lists")).some((l) => l.id === id));
  assert.equal((await get(mod.db, id)).name, "Rainy nights"); // only now that someone reported it
  ok(await mod.db.rpc("mod_list", { p_id: id, p_remove: false }));
  assert.equal(await get(mod.db, id), null);
  // A new name with something in it waits, and friends don't see it
  ok(await save(a, { p_id: id, p_name: "bad words", p_hold_reason: "Word" }));
  assert.equal(await get(b.db, id), null);
  await fails(put(b, id, 1), "not_found");
  await fails(invite(a, id, mod.name), "list_waiting");
  assert.ok(ok(await mod.db.rpc("mod_lists")).some((l) => l.id === id));
  ok(await mod.db.rpc("mod_list", { p_id: id, p_remove: false }));
  assert.equal((await get(b.db, id)).role, "member");
  ok(await invite(a, id, c.name, false));
  assert.equal(await get(c.db, id), null);
  assert.equal((await bell(c)).some(([k]) => k === "list_invite"), false);
  ok(await b.db.rpc("block_person", { p_username: a.name }));
  assert.equal(await get(b.db, id), null);
  assert.deepEqual((await get(a.db, id)).people, []);
});

test("public shared lists name who's on them; ten people at most; leaving Seenzone leaves the titles", async () => {
  const [a, ...many] = await Promise.all(Array.from({ length: 12 }, (_, i) => person(`slm${i}`, { signIn: i < 2 })));
  a.name = await nameOf(a);
  for (const p of many) { p.name = await nameOf(p); await friends(a, p); }
  const id = ok(await save(a, { p_public: true }));
  for (const p of many.slice(0, 10)) ok(await invite(a, id, p.name));
  await fails(invite(a, id, many[10].name), "list_people_full");
  ok(await answer(many[0], id)); ok(await put(many[0], id, 3));
  const seen = await get(visitor(), id);
  assert.deepEqual([seen.people.map((p) => p.username), seen.items[0].by, seen.role], [[many[0].name], null, null]);
  ok(await admin.rpc("delete_account", { p_user: many[0].id, p_username: many[0].name }));
  const after = await get(a.db, id);
  assert.deepEqual([after.people.length, after.items.map((i) => [i.name, i.by])], [9, [["Rainy 3", null]]]);
});
