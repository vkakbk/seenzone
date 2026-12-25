// Public profiles, favourites and the "want to watch" list.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, visitor } from "./helpers.mjs";

const BASE = 800_000_000 + Math.floor(Math.random() * 90_000_000);
const title = (n) => admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: BASE + n, p_name: `Film ${n}`, p_poster: `/p${n}.jpg`, p_year: 2026 }).then(ok);
const see = (id, n) => admin.rpc("mark_seen", { p_user: id, p_type: "movie", p_tmdb_id: BASE + n, p_name: `Film ${n}`, p_poster: `/p${n}.jpg`, p_year: 2026, p_season: null, p_episodes: null }).then(ok);
const want = (id, n, on = true) => admin.rpc("set_want", { p_user: id, p_type: "movie", p_tmdb_id: BASE + n, p_on: on });
const love = (id, n, on = true) => admin.rpc("set_favourite", { p_user: id, p_type: "movie", p_tmdb_id: BASE + n, p_on: on });
const save = (id, show, n = null) => admin.rpc("save_profile", { p_user: id, p_colour: 2, p_type: n === null ? null : "movie", p_tmdb_id: n === null ? null : BASE + n, p_show_seen: show });
const nameOf = async (id) => ok(await admin.from("profiles").select("username").eq("id", id).single()).username;

let a, b, anon;
before(async () => { [a, b] = await Promise.all([person("pra"), person("prb")]); anon = visitor(); await Promise.all([1, 2, 3, 4, 5, 6, 7].map(title)); });

test("the want list is yours alone, and seeing something takes it off", async () => {
  ok(await want(a.id, 1)); ok(await want(a.id, 1)); ok(await want(a.id, 2));
  assert.deepEqual(ok(await a.db.rpc("my_want_list", { p_limit: 10, p_offset: 0 })).map((r) => r.name), ["Film 2", "Film 1"]);
  assert.deepEqual(ok(await b.db.rpc("my_wants")), []);
  assert.ok((await anon.rpc("my_wants")).error);
  assert.ok((await a.db.from("want_list").select("*")).error);
  assert.ok((await a.db.rpc("set_want", { p_user: b.id, p_type: "movie", p_tmdb_id: BASE + 1, p_on: true })).error);
  await see(a.id, 1);
  assert.deepEqual(ok(await a.db.rpc("my_wants")), [{ media_type: "movie", tmdb_id: BASE + 2 }]);
  await fails(want(a.id, 1), "already_seen");
  ok(await want(a.id, 2, false));
  assert.deepEqual(ok(await a.db.rpc("my_wants")), []);
});

test("six favourites at most, only things you've seen, gone when unmarked", async () => {
  await fails(love(b.id, 1), "not_seen");
  for (const n of [1, 2, 3, 4, 5, 6, 7]) await see(b.id, n);
  for (const n of [1, 2, 3, 4, 5, 6]) ok(await love(b.id, n));
  await fails(love(b.id, 7), "six_favourites");
  ok(await love(b.id, 6));
  await fails(save(b.id, false, 7), "not_found"); // only a favourite can be the picture
  ok(await save(b.id, false, 1));
  const name = await nameOf(b.id), look = async () => ok(await anon.rpc("public_profile", { p_username: name }));
  assert.equal((await look()).picture, "/p1.jpg");
  const { id } = ok(await admin.from("titles").select("id").eq("tmdb_id", BASE + 1).single());
  ok(await b.db.from("seen").delete().eq("title_id", id));
  const now = await look();
  assert.equal(now.picture, null);
  assert.deepEqual(now.favourites.map((f) => f.name), ["Film 2", "Film 3", "Film 4", "Film 5", "Film 6"]);
});

test("what you've seen stays private until you show it", async () => {
  const p = await person("prc"), name = await nameOf(p.id);
  await see(p.id, 3);
  ok(await admin.rpc("rate", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + 3, p_season: null, p_value: 9 }));
  const seen = async (db) => ok(await db.rpc("profile_seen", { p_username: name, p_limit: 10, p_offset: 0 })).map((r) => [r.name, r.rating]);
  const stats = async (db) => ok(await db.rpc("public_profile", { p_username: name })).stats;
  for (const db of [anon, a.db]) { assert.deepEqual(await seen(db), []); assert.equal(await stats(db), null); }
  assert.deepEqual(await seen(p.db), [["Film 3", 9]]);
  assert.deepEqual(await stats(p.db), { films: 1, shows: 0, episodes: 0, films_this_year: 1, average: 9 });
  ok(await save(p.id, true));
  assert.deepEqual(await seen(anon), [["Film 3", 9]]);
  assert.equal((await stats(anon)).films, 1);

  // Held, removed and deleted reviews never show
  const write = (body, hold) => admin.rpc("save_review", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + 3, p_season: null, p_body: body, p_spoiler: false, p_hold_reason: hold }).then(ok);
  const reviews = async () => ok(await anon.rpc("profile_reviews", { p_username: name, p_limit: 10, p_offset: 0 })).map((r) => r.body);
  await write("held back for now", "Link");
  assert.deepEqual(await reviews(), []);
  await write("a perfectly fine review", null);
  assert.deepEqual(await reviews(), ["a perfectly fine review"]);

  ok(await love(p.id, 3)); ok(await want(p.id, 4));
  const copy = ok(await p.db.rpc("my_data"));
  assert.deepEqual([copy.favourites, copy.want_to_watch.map((w) => w.title), copy.account.username], [["Film 3"], ["Film 4"], name]);
  ok(await admin.rpc("delete_account", { p_user: p.id, p_username: name }));
  assert.equal(ok(await anon.rpc("public_profile", { p_username: name })), null);
  for (const table of ["favourites", "want_list"]) assert.deepEqual(ok(await admin.from(table).select("user_id").eq("user_id", p.id)), [], table);
});
