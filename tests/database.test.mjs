// Checks the database's own rules against the local copy.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ok, person, tag, visitor } from "./helpers.mjs";

const mark = (user, extra = {}) => admin.rpc("mark_seen", { p_user: user, p_type: "movie", p_tmdb_id: 11, p_name: "Film", p_poster: null, p_year: 2026, p_season: null, p_episodes: null, ...extra });

let a, b, anon;
before(async () => { [a, b] = await Promise.all([person("ann"), person("bob")]); anon = visitor(); });

test("sign-up without confirming age is refused", async () => {
  const { error } = await anon.auth.signInWithOtp({ email: `kid_${tag}@example.com`, options: { data: { username: `kid_${tag}` } } });
  assert.ok(error);
});
test("nobody can promote themselves, even through sign-up data", async () => {
  assert.ok((await a.db.from("profiles").update({ role: "superadmin" }).eq("id", a.id)).error);
  await a.db.auth.updateUser({ data: { role: "superadmin" } });
  assert.equal(ok(await a.db.from("profiles").select("role").eq("id", a.id).single()).role, "member");
});
test("members see only themselves; visitors see nobody", async () => {
  assert.deepEqual(ok(await a.db.from("profiles").select("id")), [{ id: a.id }]);
  assert.ok((await anon.from("profiles").select("id")).error);
});
test("only the server can mark titles", async () => {
  assert.ok((await a.db.rpc("mark_seen", { p_user: a.id, p_type: "movie", p_tmdb_id: 1, p_name: "x", p_poster: null, p_year: 1, p_season: null, p_episodes: null })).error);
  assert.ok((await a.db.from("seen").insert({ user_id: a.id, title_id: 1, media_type: "movie" })).error);
  assert.ok((await a.db.rpc("username_taken", { p_username: "x", p_email: "x" })).error);
});
test("lists are private, deduplicated, and only yours to clear", async () => {
  ok(await mark(a.id)); ok(await mark(a.id));
  ok(await mark(a.id, { p_type: "tv", p_tmdb_id: 22, p_season: 1, p_episodes: [1, 2, 2] }));
  const list = ok(await a.db.rpc("my_seen", { p_limit: 10, p_offset: 0 }));
  assert.deepEqual(list.map((r) => [r.media_type, r.items]).sort(), [["movie", 1], ["tv", 2]]);
  assert.deepEqual(ok(await b.db.from("seen").select("id")), []);
  ok(await b.db.from("seen").delete().eq("user_id", a.id));
  assert.equal(ok(await a.db.from("seen").select("id")).length, 3);
});
test("a show can't be marked without an episode", async () => {
  const title = ok(await admin.from("titles").select("id").eq("media_type", "tv").eq("tmdb_id", 22).single());
  assert.ok((await admin.from("seen").insert({ user_id: b.id, title_id: title.id, media_type: "tv" })).error);
});
test("bans block marking, are logged, and lifting one restores access", async () => {
  const ban = ok(await admin.from("bans").insert({ user_id: b.id, reason: "test" }).select("id").single());
  assert.equal((await mark(b.id)).error?.code, "42501");
  ok(await admin.from("bans").update({ lifted_at: new Date().toISOString() }).eq("id", ban.id));
  ok(await mark(b.id));
  const log = ok(await admin.from("audit_log").select("action").eq("target_table", "bans").eq("target_id", String(ban.id)).order("id"));
  assert.deepEqual(log.map((l) => l.action), ["insert", "update"]);
});
test("nobody reads the log directly, and nobody can edit it", async () => {
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", b.id));
  for (const p of [a, b]) assert.ok((await p.db.from("audit_log").select("id")).error);
  assert.ok(ok(await b.db.rpc("mod_log", { p_before: null })).length); // staff see it through the moderator page
  assert.ok((await a.db.rpc("mod_log", { p_before: null })).error);
  assert.ok((await admin.from("audit_log").delete().gt("id", 0)).error);
  assert.ok((await b.db.from("bans").insert({ user_id: a.id, reason: "x" })).error);
});
test("username check lets an unfinished sign-up retry, without showing whose name it is", async () => {
  const taken = (name, e) => admin.rpc("username_taken", { p_username: name, p_email: e }).then(ok);
  const email = `half_${tag}@example.com`, half = `half_${tag}`.slice(0, 20);
  ok(await visitor().auth.signInWithOtp({ email, options: { data: { username: half, adult_confirmed: true } } }));
  assert.deepEqual([await taken(half, email), await taken(half, "other@example.com")], [false, true]);
  assert.deepEqual([await taken(`ann_${tag}`, a.email), await taken(`ann_${tag}`, "other@example.com")], [true, true]);
});
