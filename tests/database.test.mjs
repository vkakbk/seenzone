// Checks the database's own rules against the local copy.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: pub, SUPABASE_SECRET_KEY: secret } = process.env;
assert.match(url ?? "", /127\.0\.0\.1|localhost/, "These tests only run against a local database");
const make = (key) => createClient(url, key, { auth: { persistSession: false } });
const admin = make(secret);
const tag = Date.now().toString(36);
const ok = ({ data, error }) => { assert.equal(error, null); return data; };

async function person(name) {
  const email = `${name}_${tag}@example.com`;
  const { user } = ok(await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { username: `${name}_${tag}`, adult_confirmed: true } }));
  const { properties } = ok(await admin.auth.admin.generateLink({ type: "magiclink", email }));
  const db = make(pub);
  ok(await db.auth.verifyOtp({ email, token: properties.email_otp, type: "email" }));
  return { id: user.id, email, db };
}
const mark = (user, extra = {}) => admin.rpc("mark_seen", { p_user: user, p_type: "movie", p_tmdb_id: 11, p_name: "Film", p_poster: null, p_year: 2026, p_season: null, p_episodes: null, ...extra });

let a, b, anon;
before(async () => { [a, b] = await Promise.all([person("ann"), person("bob")]); anon = make(pub); });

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
test("staff can read the log, members can't, nobody can edit it", async () => {
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", b.id));
  assert.ok(ok(await b.db.from("audit_log").select("id").limit(1)).length);
  assert.deepEqual(ok(await a.db.from("audit_log").select("id")), []);
  assert.ok((await admin.from("audit_log").delete().gt("id", 0)).error);
  assert.ok((await b.db.from("bans").insert({ user_id: a.id, reason: "x" })).error);
});
test("username check lets the same email retry", async () => {
  const taken = (e) => admin.rpc("username_taken", { p_username: `ann_${tag}`, p_email: e }).then(ok);
  assert.equal(await taken(a.email), false);
  assert.equal(await taken("other@example.com"), true);
});
