// Renaming, leaving, your copy of your data, and star ratings.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, fails, ok, person, tag, visitor } from "./helpers.mjs";

const FILM = 700_000_000 + Math.floor(Math.random() * 90_000_000), SHOW = FILM + 1;
const see = async (id, extra = {}) => ok(await admin.rpc("mark_seen", { p_user: id, p_type: "movie", p_tmdb_id: FILM, p_name: "Rated Film", p_poster: null, p_year: 2026, p_season: null, p_episodes: null, ...extra }));
const seeShow = (id, season) => see(id, { p_type: "tv", p_tmdb_id: SHOW, p_name: "Rated Show", p_season: season, p_episodes: [1, 2] });
const rate = (id, value, extra = {}) => admin.rpc("rate", { p_user: id, p_type: "movie", p_tmdb_id: FILM, p_season: null, p_value: value, ...extra });
const score = async (db, type = "movie", season = null) => ok(await db.rpc("title_score", { p_type: type, p_tmdb_id: type === "tv" ? SHOW : FILM, p_season: season }))[0];
const nameOf = async (id) => ok(await admin.from("profiles").select("username").eq("id", id).single()).username;

let staff, boss, anon;
before(async () => {
  [staff, boss] = await Promise.all([person("acmod"), person("acboss")]); anon = visitor();
  ok(await admin.from("profiles").update({ role: "moderator" }).eq("id", staff.id));
});

test("a score needs five people who've been here a day, and one person counts once", async () => {
  const people = await Promise.all(["r1", "r2", "r3", "r4"].map((n) => person(n, { signIn: false })));
  const [fifth, fresh] = await Promise.all([person("r5"), person("r6", { age: 0, signIn: false })]);
  const all = [...people, fifth, fresh];
  await fails(rate(fifth.id, 8), "not_seen");
  await Promise.all(all.map((p) => see(p.id)));
  for (const p of people) ok(await rate(p.id, 6));
  ok(await rate(fresh.id, 1));
  assert.deepEqual(await score(anon), { score: null, people: 4, needed: 5, mine: null });
  ok(await rate(fifth.id, 1)); ok(await rate(fifth.id, 10));
  assert.deepEqual(await score(fifth.db), { score: 6.8, people: 5, needed: 5, mine: 10 });
  assert.ok((await rate(fifth.id, 11)).error);
  // Banned people drop out
  ok(await admin.from("bans").insert({ user_id: people[0].id, reason: "test" }));
  assert.equal((await score(anon)).people, 4);
  await fails(rate(people[0].id, 5), "blocked");
  // Unmarking takes the rating with it
  ok(await fifth.db.from("seen").delete().eq("user_id", fifth.id));
  assert.equal((await score(fifth.db)).mine, null);
});

test("shows are rated by season, and the show's score covers them all", async () => {
  const p = await person("tvr");
  await seeShow(p.id, 1); await seeShow(p.id, 2);
  const season = (n, v) => rate(p.id, v, { p_type: "tv", p_tmdb_id: SHOW, p_season: n });
  ok(await season(1, 4)); ok(await season(2, 8));
  assert.equal((await score(p.db, "tv", 1)).mine, 4);
  assert.deepEqual(await score(p.db, "tv"), { score: null, people: 1, needed: 5, mine: null });
  // One episode left in the season: the rating stays. None left: it goes.
  ok(await p.db.from("seen").delete().eq("season_number", 1).eq("episode_number", 1));
  assert.equal((await score(p.db, "tv", 1)).mine, 4);
  ok(await p.db.from("seen").delete().eq("season_number", 1));
  assert.equal((await score(p.db, "tv", 1)).mine, null);
  assert.equal((await score(p.db, "tv", 2)).mine, 8);
  ok(await season(2, null));
  assert.equal((await score(p.db, "tv", 2)).mine, null);
});

test("a username changes once a month, and nobody can grab the old one", async () => {
  const [p, other] = await Promise.all([person("ren"), person("ren2")]);
  const change = (who, name) => admin.rpc("change_username", { p_user: who.id, p_username: name });
  const old = await nameOf(p.id), next = `n_${tag}`;
  await fails(change(p, "No Spaces"), "bad_name");
  await fails(change(p, "deleted_abc"), "taken");
  await fails(change(p, await nameOf(other.id)), "taken");
  ok(await change(p, next));
  assert.equal(await nameOf(p.id), next);
  await fails(change(p, `m_${tag}`), "too_soon");
  await fails(change(other, old), "taken");
  assert.equal(ok(await admin.rpc("username_taken", { p_username: old, p_email: "x@example.com" })), true);
  assert.ok(ok(await p.db.rpc("my_account"))[0].rename_from);
  assert.deepEqual(ok(await staff.db.rpc("past_names", { p_username: next })), [old]);
  await fails(p.db.rpc("past_names", { p_username: next }), "blocked");
  // They can have their own name back once the wait is over
  ok(await admin.from("profiles").update({ username_changed_at: "2026-01-01" }).eq("id", p.id));
  ok(await change(p, old));
});

test("addresses: no throwaways, and none while banned, even through the auth API", async () => {
  const p = await person("adr");
  assert.ok((await p.db.auth.updateUser({ email: "x@mailinator.com" })).error);
  ok(await admin.from("bans").insert({ user_id: p.id, reason: "test" }));
  assert.ok((await p.db.auth.updateUser({ email: `fresh_${tag}@example.com` })).error);
});

test("your copy has your things in it and nobody else's", async () => {
  const [p, other] = await Promise.all([person("cpy"), person("cpy2")]);
  await see(p.id); await see(other.id);
  ok(await rate(p.id, 7));
  ok(await admin.rpc("save_review", { p_user: other.id, p_type: "movie", p_tmdb_id: FILM, p_season: null, p_body: "somebody else's words", p_spoiler: false, p_hold_reason: null }));
  ok(await admin.rpc("save_review", { p_user: p.id, p_type: "movie", p_tmdb_id: FILM, p_season: null, p_body: "my very own words", p_spoiler: false, p_hold_reason: null }));
  const data = ok(await p.db.rpc("my_data"));
  assert.equal(data.account.email, p.email);
  assert.deepEqual(data.seen.map((s) => s.title), ["Rated Film (2026)"]);
  assert.equal(data.ratings[0].stars_out_of_10, 7);
  assert.equal(data.reviews[0].text, "my very own words");
  assert.ok(!JSON.stringify(data).includes("somebody else"));
  assert.ok((await anon.rpc("my_data")).error);
});

test("deleting an account takes everything but an empty shell", async () => {
  const [p, friend] = await Promise.all([person("bye"), person("stay")]);
  const name = await nameOf(p.id);
  await see(p.id); await see(friend.id);
  ok(await rate(p.id, 3));
  const save = (id, body) => admin.rpc("save_review", { p_user: id, p_type: "movie", p_tmdb_id: FILM, p_season: null, p_body: body, p_spoiler: false, p_hold_reason: null }).then(ok);
  await save(p.id, "secret words of a leaver"); await save(friend.id, "a friend's fine review");
  const [mine, theirs] = await Promise.all([p, friend].map(async (x) => ok(await admin.from("reviews").select("id").eq("user_id", x.id).single()).id));
  ok(await admin.rpc("cast_vote", { p_user: p.id, p_review: theirs, p_value: 1 }));
  ok(await admin.rpc("cast_vote", { p_user: friend.id, p_review: mine, p_value: -1 }));
  ok(await admin.rpc("report_review", { p_user: friend.id, p_review: mine, p_reason: "abuse", p_details: "look" }));
  const { room_id } = ok(await admin.rpc("ask_for_room", { p_user: p.id, p_type: "movie", p_tmdb_id: FILM, p_season: null, p_episode: null }))[0];
  ok(await admin.rpc("report_review", { p_user: p.id, p_review: theirs, p_reason: "other", p_details: "private grumble" }));

  await fails(admin.rpc("delete_account", { p_user: p.id, p_username: "wrong" }), "wrong_name");
  assert.ok((await p.db.rpc("delete_account", { p_user: p.id, p_username: name })).error); // only through the site
  ok(await admin.rpc("delete_account", { p_user: p.id, p_username: name }));

  for (const table of ["seen", "ratings", "reviews", "messages", "review_votes", "room_asks"]) assert.deepEqual(ok(await admin.from(table).select("user_id").eq("user_id", p.id)), [], table);
  const shell = ok(await admin.from("profiles").select("username, deleted_at, role").eq("id", p.id).single());
  assert.match(shell.username, /^deleted_[0-9a-f]{12}$/);
  assert.ok(shell.deleted_at);
  assert.equal(ok(await admin.auth.admin.getUserById(p.id)).user.email || null, null);
  assert.ok((await p.db.auth.getUser()).error);
  const reports = ok(await admin.from("reports").select("status, details, reporter_id").in("target_id", [String(mine), String(theirs)]).eq("target_type", "review"));
  assert.equal(reports.find((r) => r.reporter_id === friend.id).status, "dismissed");
  assert.equal(reports.find((r) => r.reporter_id === p.id).details, null);
  const log = ok(await admin.from("audit_log").select("*").eq("target_table", "reviews").eq("target_id", String(mine)));
  assert.deepEqual(log.map((l) => [l.action, l.before]), [["erase", { user_id: p.id }]]);
  assert.ok(room_id);
  // The address and name are free again
  const back = ok(await admin.auth.admin.createUser({ email: p.email, email_confirm: true, user_metadata: { username: name, adult_confirmed: true } }));
  assert.notEqual(back.user.id, p.id);
});

test("a banned person can't delete their way out, and the last superadmin can't leave", async () => {
  const p = await person("esc");
  ok(await admin.from("bans").insert({ user_id: p.id, reason: "test", ends_at: new Date(Date.now() + 86_400_000).toISOString() }));
  ok(await admin.rpc("delete_account", { p_user: p.id, p_username: await nameOf(p.id) }));
  assert.equal(ok(await admin.rpc("email_banned", { p_email: p.email.toUpperCase() })), true);
  assert.ok((await admin.auth.admin.createUser({ email: p.email, email_confirm: true, user_metadata: { username: `e_${tag}`, adult_confirmed: true } })).error);
  assert.equal(ok(await admin.from("bans").select("id").eq("user_id", p.id)).length, 1);

  const others = ok(await admin.from("profiles").select("id").eq("role", "superadmin").is("deleted_at", null));
  if (!others.length) {
    ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", boss.id));
    await fails(admin.rpc("delete_account", { p_user: boss.id, p_username: await nameOf(boss.id) }), "last_superadmin");
  } // Otherwise somebody real holds the role here: leave their account alone.
});
