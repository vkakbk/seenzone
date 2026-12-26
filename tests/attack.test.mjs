// What someone with the site's public key, or an ordinary account, could try straight against the database.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, before, test } from "node:test";
import { admin, fails, ok, person, tag, visitor } from "./helpers.mjs";

const sql = (q) => { const r = spawnSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq"], { input: q, encoding: "utf8", windowsHide: true }); assert.equal(r.stderr, ""); return r.stdout.trim().split("\n").filter(Boolean); };
let a, b;
before(async () => { [a, b] = await Promise.all([person("xa"), person("xb")]); });
after(async () => { await b.db.removeAllChannels(); b.db.realtime.disconnect(); });

// Adding a function to this list is a decision. A new one that turns up here by accident fails the test.
const ANYONE = "asks_needed featured film_rooms get_list invite_required list_nights list_replies list_reviews lists_of one_review open_rooms profile_reviews profile_seen public_profile room_states showings_on title_score".split(" ");
const STAFF = "answer_complaint ban_person clear_problem create_invite decide_appeal feature_title find_people give_strike list_complaints list_invites list_problems mod_appeals mod_decide mod_list mod_lists mod_log mod_message mod_messages mod_overview mod_queue mod_replies mod_reply mod_room mod_rooms open_room past_names person_card revoke_invite set_invite_only set_role switch_rooms undo_penalty".split(" ");
const MEMBERS = "accept_warning bell_count block_author block_person both_want call_off_night delete_message delete_review_reply drop_follower end_match end_taste follows_star hide_highlight how_we_stand is_favourite join_showing list_messages lists_for make_appeal mod_waiting my_account my_all_time my_asks my_bell my_blocks my_data my_dates my_diary my_feed my_likes my_matches my_notices my_people my_review my_rooms my_seen my_shows my_skips my_standing my_stars my_tastes my_want_list my_wants my_year my_years read_bell read_room rooms_been read_notices room_highlights room_info room_names seen_among steer_showing taste_with typing unblock".split(" ");
const allowed = (role) => sql(`select distinct p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('${role}', p.oid, 'execute') order by 1;`);

test("only the functions we meant to are open", () => {
  assert.deepEqual(allowed("anon"), ANYONE);
  assert.deepEqual(allowed("authenticated"), [...ANYONE, ...STAFF, ...MEMBERS].sort());
  assert.deepEqual(sql("select p.proname from pg_proc p where p.pronamespace = 'private'::regnamespace and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')) order by 1;"), ["is_staff", "may_listen"]);
  assert.deepEqual(sql("select p.proname from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and coalesce(array_to_string(p.proconfig, ','), '') !~ 'search_path=';"), []);
});
test("tables: closed, except your own few rows and the list of titles", async () => {
  const tables = sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm') order by 1;");
  assert.deepEqual(sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;"), []);
  const readable = async (db) => (await Promise.all(tables.map(async (t) => [t, !(await db.from(t).select("*").limit(1)).error]))).filter(([, yes]) => yes).map(([t]) => t);
  assert.deepEqual(await readable(visitor()), ["titles"]);
  assert.deepEqual(await readable(a.db), ["profiles", "seen", "titles"]);
  assert.deepEqual(ok(await a.db.from("profiles").select("id")).map((p) => p.id), [a.id]);
  for (const t of tables) for (const db of [visitor(), a.db]) assert.ok((await db.from(t).insert({})).error, `${t} took a new row`);
  const rights = "select grantee || ' ' || table_name || ' ' || privilege_type from information_schema.role_table_grants where table_schema in ('public', 'private') and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1;";
  assert.deepEqual(sql(rights), ["anon titles SELECT", "authenticated profiles SELECT", "authenticated seen DELETE", "authenticated seen SELECT", "authenticated titles SELECT"]);
});
test("every staff function turns an ordinary member away", async () => {
  // One way of calling each, with believable values for whatever it wants.
  const value = (type, name) => (/boolean/.test(type) ? true : /media_type/.test(type) ? "movie" : /app_role/.test(type) ? "superadmin" : /int/.test(type) ? 1 : name === "p_type" ? "ban" : "spoiler");
  const calls = sql(`select p.proname, coalesce((select string_agg(n || '=' || format_type(t, null), '|' order by i) from unnest(p.proargnames, p.proargtypes::oid[]) with ordinality as x (n, t, i) where t is not null), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (${STAFF.map((s) => `'${s}'`)});`).map((l) => l.split("|")).map(([name, ...args]) => [name, Object.fromEntries(args.filter(Boolean).map((x) => x.split("=")).map(([n, t]) => [n, value(t, n)]))]);
  assert.equal(calls.length, STAFF.length);
  for (const [name, args] of calls) {
    const { data, error } = await a.db.rpc(name, args);
    assert.ok(error ? ["blocked", "not_found"].includes(error.message) : Array.isArray(data) && !data.length, `${name} answered ${JSON.stringify(data ?? error)}`);
  }
  assert.equal(ok(await a.db.rpc("mod_waiting")), 0);
  assert.equal(ok(await admin.from("profiles").select("role").eq("id", a.id).single()).role, "member");
});
test("going around the join form doesn't get past its rules", async () => {
  const anon = visitor(), join = (name, data, email = `${name}_${tag}@example.com`) => visitor().auth.signInWithOtp({ email, options: { data: { username: `${name}_${tag}`.slice(0, 20), adult_confirmed: true, ...data } } });
  assert.ok((await join("x1", { adult_confirmed: false })).error);
  assert.ok((await join("x2", { username: "<b>bold</b>" })).error);
  assert.ok((await join("x3", { username: "deleted_abc" })).error);
  assert.ok((await join("x4", {}, `x4_${tag}@mailinator.com`)).error);
  assert.ok((await anon.auth.signInAnonymously()).error);
  // A password sign-up gets no session until the emailed code is used, and can't pick its own role
  const { data } = await anon.auth.signUp({ email: `x5_${tag}@example.com`, password: "long-enough-password", options: { data: { username: `x5_${tag}`.slice(0, 20), adult_confirmed: true, role: "superadmin" } } });
  assert.equal(data.session, null);
  assert.ok((await anon.auth.signInWithPassword({ email: `x5_${tag}@example.com`, password: "long-enough-password" })).error);
  assert.equal(ok(await admin.from("profiles").select("role").eq("username", `x5_${tag}`.slice(0, 20)).single()).role, "member");
  // Nor by changing the account afterwards
  const { username } = ok(await a.db.from("profiles").select("username").single());
  await a.db.auth.updateUser({ data: { username: "admin", role: "superadmin" } });
  assert.deepEqual(ok(await a.db.from("profiles").select("username, role").single()), { username, role: "member" });
  assert.ok((await a.db.auth.updateUser({ email: `x_${tag}@mailinator.com` })).error);
});
test("a name taken by someone who never finished joining comes back after a day", async () => {
  const name = `sq_${tag}`.slice(0, 20), email = `squat_${tag}@example.com`;
  ok(await visitor().auth.signInWithOtp({ email, options: { data: { username: name, adult_confirmed: true } } }));
  const taken = () => admin.rpc("username_taken", { p_username: name, p_email: "someone@example.com" }).then(ok);
  assert.equal(await taken(), true);
  sql(`update auth.users set created_at = now() - interval '25 hours' where email = '${email}';`);
  assert.equal(await taken(), false);
  const { user } = ok(await admin.auth.admin.createUser({ email: `real_${tag}@example.com`, email_confirm: true, user_metadata: { username: name, adult_confirmed: true } }));
  assert.equal(ok(await admin.from("profiles").select("id").eq("username", name).single()).id, user.id);
  await fails(admin.rpc("change_username", { p_user: b.id, p_username: name }), "taken"); // someone real keeps theirs
});
test("a room can't be overheard or faked on an open channel", async () => {
  const film = 990_000_000 + Math.floor(Math.random() * 9_000_000), got = [];
  const args = { p_type: "movie", p_tmdb_id: film, p_name: "Film", p_poster: null, p_year: 2026 };
  ok(await admin.rpc("mark_seen", { p_user: a.id, ...args, p_season: null, p_episodes: null }));
  ok(await admin.from("profiles").update({ role: "superadmin" }).eq("id", a.id));
  const room = ok(await a.db.rpc("open_room", { p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null }));
  ok(await admin.from("profiles").update({ role: "member" }).eq("id", a.id));
  const spy = b.db.channel(`room:${room}`, { config: { private: false } });
  for (const event of ["message", "news", "remove"]) spy.on("broadcast", { event }, (m) => got.push(m));
  await new Promise((done) => spy.subscribe((s) => { if (s !== "CLOSED") done(); }));
  ok(await admin.rpc("post_message", { p_user: a.id, p_room: room, p_body: "a secret", p_hold_reason: null }));
  await new Promise((r) => setTimeout(r, 2000));
  assert.deepEqual(got, []);
  assert.deepEqual(ok(await b.db.rpc("list_messages", { p_room: room, p_before: null })), []);
  const info = ok(await b.db.rpc("room_info", { p_room: room }))[0];
  assert.equal(info.can_read, false);
});
