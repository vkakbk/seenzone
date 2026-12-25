// Act 2's finish line: a fake brigade gets caught.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, tag, visitor } from "./helpers.mjs";

const film = 100_000_000 + Math.floor(Math.random() * 900_000_000);
let ann, bob, mod;
const see = (user, id = film) => admin.rpc("mark_seen", { p_user: user, p_type: "movie", p_tmdb_id: id, p_name: "Film", p_poster: null, p_year: 2026, p_season: null, p_episodes: null });
const write = (user, extra = {}) => admin.rpc("save_review", { p_user: user, p_type: "movie", p_tmdb_id: film, p_season: null, p_body: "A very good film indeed.", p_spoiler: false, p_hold_reason: null, ...extra });
const vote = (user, review, value) => admin.rpc("cast_vote", { p_user: user, p_review: review, p_value: value }).single();
const list = async (db, id = film) => ok(await db.rpc("list_reviews", { p_type: "movie", p_tmdb_id: id, p_season: null, p_sort: "top", p_limit: 50, p_offset: 0 }));
const idOf = async (user) => ok(await admin.from("reviews").select("id").eq("user_id", user).single()).id;
const crowd = (name, n, age) => Promise.all(Array.from({ length: n }, (_, i) => person(`${name}${i}`, { age, signIn: false })));
/** A fresh film with one review on it. */
async function reviewed(name) {
  const author = await person(name, { signIn: false });
  const id = film + Math.floor(Math.random() * 1e8) + 1;
  ok(await see(author.id, id)); ok(await write(author.id, { p_tmdb_id: id }));
  return { film: id, review: await idOf(author.id) };
}

before(async () => {
  [ann, bob, mod] = await Promise.all([person("ann"), person("bob"), person("mod")]);
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", mod.id));
});

test("you can only review what you've seen, once, and edits replace it", async () => {
  await fails(write(ann.id), "not_seen");
  ok(await see(ann.id));
  assert.equal(ok(await write(ann.id)), "visible");
  ok(await write(ann.id, { p_body: "Changed my mind, it was bad." }));
  const rows = await list(visitor());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].body, "Changed my mind, it was bad.");
  assert.equal(rows[0].edited, true);
});
test("tv is reviewed one season at a time", async () => {
  const show = film + 5;
  ok(await admin.rpc("mark_seen", { p_user: ann.id, p_type: "tv", p_tmdb_id: show, p_name: "Show", p_poster: null, p_year: 2026, p_season: 1, p_episodes: [1] }));
  const season = (n) => write(ann.id, { p_type: "tv", p_tmdb_id: show, p_season: n });
  ok(await season(1));
  await fails(season(2), "not_seen");
  await fails(season(null), "not_seen");
});
test("nobody can go around the server or read raw votes", async () => {
  const id = ok(await admin.from("reviews").select("id").eq("user_id", ann.id).eq("media_type", "movie").single()).id;
  for (const call of [
    bob.db.rpc("save_review", { p_user: ann.id, p_type: "movie", p_tmdb_id: film, p_season: null, p_body: "hacked hacked", p_spoiler: false, p_hold_reason: null }),
    bob.db.rpc("cast_vote", { p_user: ann.id, p_review: id, p_value: 1 }),
    bob.db.rpc("delete_review", { p_user: ann.id, p_review: id }),
    bob.db.rpc("report_review", { p_user: ann.id, p_review: id, p_reason: "spam", p_details: "" }),
    bob.db.from("reviews").select("id"), bob.db.from("review_votes").select("value"),
    bob.db.from("moderation_settings").update({ spike_votes: 1 }).eq("only_row", true),
  ]) assert.ok((await call).error);
  await fails(bob.db.rpc("mod_queue", { p_removed: false }), "blocked");
  await fails(bob.db.rpc("mod_decide", { p_review: id, p_action: "remove" }), "blocked");
  assert.ok((await visitor().rpc("mod_queue", { p_removed: false })).error);
});
test("one vote each, changeable, never on your own", async () => {
  const id = ok(await admin.from("reviews").select("id").eq("user_id", ann.id).eq("media_type", "movie").single()).id;
  await fails(vote(ann.id, id, 1), "own_review");
  assert.equal(ok(await vote(bob.id, id, 1)).score, 1);
  assert.equal(ok(await vote(bob.id, id, 1)).score, 1);
  assert.equal(ok(await vote(bob.id, id, -1)).score, -1);
  assert.equal(ok(await vote(bob.id, id, 0)).score, 0);
  assert.ok((await vote(bob.id, id, 5)).error);
});
test("votes from brand-new accounts wait a day", async () => {
  const { review } = await reviewed("nora");
  const fresh = await person("fresh", { age: 0, signIn: false });
  const r = ok(await vote(fresh.id, review, 1));
  assert.deepEqual([r.score, r.counts], [0, false]);
  ok(await admin.from("profiles").update({ created_at: new Date(Date.now() - 2 * 86_400_000).toISOString() }).eq("id", fresh.id));
  assert.equal(ok(await vote(fresh.id, review, 1)).score, 1);
});
test("FINISH LINE: a downvote brigade is caught, hidden, and thrown out for good", async () => {
  const { film: id, review } = await reviewed("target");
  const [fans, trolls] = await Promise.all([crowd("fan", 3, 60), crowd("troll", 14, 3)]);
  for (const f of fans) ok(await vote(f.id, review, 1));
  assert.equal((await list(visitor(), id))[0].score, 3);
  await Promise.all(trolls.map((t) => vote(t.id, review, -1).then(ok))); // all at once

  let [row] = await list(visitor(), id);
  assert.deepEqual([row.frozen, row.score], [true, null]);
  const item = ok(await mod.db.rpc("mod_queue", { p_removed: false })).find((q) => q.id === review);
  assert.deepEqual([item.spike_direction, item.spike_votes, item.spike_young], [-1, 14, 14]);

  ok(await mod.db.rpc("mod_decide", { p_review: review, p_action: "void_votes" }));
  [row] = await list(visitor(), id);
  assert.deepEqual([row.frozen, row.score], [false, 3]);
  // Taking a thrown-out vote back and casting it again doesn't revive it.
  ok(await vote(trolls[0].id, review, 0));
  assert.equal(ok(await vote(trolls[0].id, review, -1)).score, 3);
  const log = ok(await admin.from("audit_log").select("actor_id").eq("target_table", "reviews").eq("target_id", String(review)).order("id", { ascending: false }).limit(1));
  assert.equal(log[0].actor_id, mod.id);
});
test("fake praise is caught too; a real crowd isn't", async () => {
  const [fake, real] = await Promise.all([reviewed("puffed"), reviewed("loved")]);
  const [bots, regulars] = await Promise.all([crowd("bot", 10, 2), crowd("reg", 16, 90)]);
  await Promise.all([...bots.map((b) => vote(b.id, fake.review, 1).then(ok)), ...regulars.map((r) => vote(r.id, real.review, 1).then(ok))]);
  assert.equal((await list(visitor(), fake.film))[0].frozen, true);
  assert.deepEqual((await list(visitor(), real.film)).map((r) => [r.frozen, r.score]), [[false, 16]]);
  ok(await mod.db.rpc("mod_decide", { p_review: fake.review, p_action: "keep_votes" }));
  assert.equal((await list(visitor(), fake.film))[0].score, 10);
});
test("held reviews stay hidden until approved", async () => {
  ok(await see(bob.id));
  assert.equal(ok(await write(bob.id, { p_hold_reason: "Link" })), "held");
  const id = await idOf(bob.id);
  assert.ok(!(await list(ann.db)).some((r) => r.id === id));
  assert.equal(ok(await bob.db.rpc("my_review", { p_type: "movie", p_tmdb_id: film, p_season: null }))[0].status, "held");
  assert.equal(ok(await ann.db.rpc("my_review", { p_type: "movie", p_tmdb_id: film, p_season: null }))[0].status, "visible");
  ok(await mod.db.rpc("mod_decide", { p_review: id, p_action: "approve" }));
  assert.ok((await list(ann.db)).some((r) => r.id === id));
});
test("reports reach the queue; spoiler marks stick; removal is final for the author", async () => {
  const id = await idOf(bob.id);
  const report = (user, reason) => admin.rpc("report_review", { p_user: user, p_review: id, p_reason: reason, p_details: "look" });
  await fails(report(bob.id, "spam"), "own_review");
  ok(await report(ann.id, "spoiler")); ok(await report(ann.id, "spoiler"));
  const item = ok(await mod.db.rpc("mod_queue", { p_removed: false })).find((q) => q.id === id);
  assert.deepEqual(item.reports, [{ reason: "spoiler", details: "look" }]);
  ok(await mod.db.rpc("mod_decide", { p_review: id, p_action: "spoiler" }));
  ok(await write(bob.id, { p_spoiler: false }));
  assert.equal((await list(ann.db)).find((r) => r.id === id).spoiler, true);
  assert.ok(!ok(await mod.db.rpc("mod_queue", { p_removed: false })).some((q) => q.id === id));

  ok(await mod.db.rpc("mod_decide", { p_review: id, p_action: "remove" }));
  await fails(write(bob.id), "removed");
  ok(await admin.rpc("delete_review", { p_user: bob.id, p_review: id }));
  await fails(write(bob.id), "removed");
  assert.ok(ok(await mod.db.rpc("mod_queue", { p_removed: true })).some((q) => q.id === id));
});
test("deleting hides a review but keeps the evidence", async () => {
  const id = ok(await admin.from("reviews").select("id").eq("user_id", ann.id).eq("media_type", "movie").single()).id;
  ok(await admin.rpc("delete_review", { p_user: bob.id, p_review: id })); // not Bob's: nothing happens
  assert.ok((await list(visitor())).some((r) => r.id === id));
  ok(await admin.rpc("delete_review", { p_user: ann.id, p_review: id }));
  assert.ok(!(await list(visitor())).some((r) => r.id === id));
  assert.ok(ok(await admin.from("reviews").select("body").eq("id", id).single()).body);
});
test("limits: new accounts get a third, even when racing", async () => {
  const eager = await person("eager", { age: 0, signIn: false });
  ok(await see(eager.id));
  const tries = await Promise.all(Array.from({ length: 8 }, () => write(eager.id)));
  assert.equal(tries.filter((t) => !t.error).length, 3);
  assert.ok(tries.filter((t) => t.error).every((t) => t.error.message === "too_fast"));
});
test("banned people can't review, vote or report", async () => {
  const { review } = await reviewed("bystander");
  const rude = await person("rude", { signIn: false });
  ok(await see(rude.id));
  ok(await admin.from("bans").insert({ user_id: rude.id, reason: "test" }));
  await fails(write(rude.id), "blocked");
  await fails(vote(rude.id, review, -1), "blocked");
  await fails(admin.rpc("report_review", { p_user: rude.id, p_review: review, p_reason: "spam", p_details: "" }), "blocked");
});
test("throwaway emails can't sign up", async () => {
  const join = (email) => admin.auth.admin.createUser({ email, user_metadata: { username: `x_${tag}`.slice(0, 20), adult_confirmed: true } });
  assert.ok((await join(`a_${tag}@mailinator.com`)).error);
  assert.ok((await join(`a_${tag}@sub.mailinator.com`)).error);
});
