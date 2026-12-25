// Times every question the pages ask, with 5,000 pretend people in a practice copy of the database.
// The real one isn't touched, and the copy is deleted at the end.  node scripts/crowd.mjs [--keep]
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOX, drop, dump, fresh, restore, sql, surprises } from "./database.mjs";

const DB = "crowd", SLOW = 100, RARE = 400;
const limit = (name) => (rare.includes(name) ? RARE : SLOW);
const rare = ["your data", "staff: overview"]; // a download, and a page of totals only staff open
const folder = mkdtempSync(join(tmpdir(), "crowd-")), file = join(folder, "shape.dump");
try {
  const d = await dump(file);
  if (d.code !== 0) throw new Error(d.errors);
  fresh(DB);
  const r = await restore(file, DB, "--schema-only"), odd = surprises(r.errors);
  if (odd.length) throw new Error(odd.join("\n"));
  let t = Date.now();
  sql(`set session_replication_role = replica; select setseed(0.4);
insert into public.moderation_settings default values;
create temp table p as select n, gen_random_uuid() as id from generate_series(1, 5000) n; create unique index on p (n);
insert into auth.users (id, email) select id, 'p' || n || '@example.com' from p;
insert into public.profiles (id, username, adult_confirmed_at, created_at, show_seen, role)
  select id, 'person_' || n, now(), now() - random() * interval '400 days' - interval '2 days', n % 3 = 0, case when n = 2 then 'superadmin' else 'member' end::public.app_role from p;
insert into public.titles (media_type, tmdb_id, name, poster_path, year, minutes, kinds, makers, countries, directors, leads, facts_at)
  select case when n % 4 = 0 then 'tv' else 'movie' end::public.media_type, n, 'Title ' || n, '/x.jpg', 1980 + n % 46, 40 + n % 120, array['Kind ' || n % 18], array['Maker ' || n % 400], array[(array['IN', 'US', 'GB', 'KR', 'FR'])[1 + n % 5]], jsonb_build_array(jsonb_build_object('id', 1 + n % 400, 'name', 'Maker ' || n % 400, 'photo', null)),
    (select jsonb_agg(jsonb_build_object('id', 1000 + (n * 7 + i * 31) % 3000, 'name', 'Actor ' || i, 'photo', '/a.jpg')) from generate_series(1, 10) i), now() from generate_series(1, 4000) n;
create temp table t as select id, media_type, tmdb_id from public.titles; create unique index on t (tmdb_id);
-- Squaring the random number makes a few titles far more popular than the rest, as in life. Person 1 has seen 3,000 things.
insert into public.seen (user_id, title_id, media_type, season_number, episode_number, seen_at)
  select p.id, t.id, t.media_type, case t.media_type when 'tv' then 1 + k % 3 end, case t.media_type when 'tv' then 1 + k % 10 end, now() - random() * interval '400 days'
  from (select n, k, 1 + floor(4000 * random() ^ 2)::int as pick from generate_series(1, 5000) n, generate_series(1, 120) k union all select 1, k, 1 + k % 4000 from generate_series(1, 3500) k) x
  join p on p.n = x.n join t on t.tmdb_id = x.pick on conflict do nothing;
update public.seen set watched_on = seen_at::date;
insert into public.rewatches (seen_id, watched_on) select id, (seen_at + interval '40 days')::date from public.seen where id % 20 = 0;
insert into public.ratings (user_id, title_id, media_type, season_number, value) select distinct on (user_id, title_id, season_number) user_id, title_id, media_type, season_number, 1 + floor(random() * 10)::int from public.seen where random() < .5 or user_id = (select id from p where n = 1);
insert into public.reviews (user_id, title_id, media_type, season_number, body, created_at)
  select user_id, title_id, media_type, season_number, repeat('A thoughtful line about the film. ', 1 + floor(random() * 8)::int), seen_at from (select distinct on (user_id, title_id, season_number) * from public.seen) s
  where title_id = (select id from t where tmdb_id = 1) or random() < .08;
insert into public.review_votes (review_id, user_id, value, cast_at) select r.id, p.id, case when random() < .8 then 1 else -1 end, now() - random() * interval '90 days' from public.reviews r cross join generate_series(1, 8) k join p on p.n = 1 + (r.id * 7 + k * 613) % 5000 on conflict do nothing;
insert into public.stars (id, name) select n, 'Star ' || n from generate_series(1, 500) n;
insert into public.star_works (star_id, media_type, tmdb_id, name, released) select s.id, 'movie', 1 + (s.id * 3 + k) % 4000, 'Coming ' || k, current_date + k * 20 from public.stars s, generate_series(1, 8) k;
insert into public.star_follows (user_id, star_id) select p.id, 1 + (p.n * 7 + k * 31) % 500 from p, generate_series(1, 40) k on conflict do nothing;
insert into public.taste_pairs (asker_id, other_id, agreed_at) select a.id, b.id, now() from p a join p b on b.n between 2 and 60 where a.n = 1 on conflict do nothing;
insert into public.list_members (list_id, user_id, joined_at) select l.id, p.id, now() from public.lists l cross join generate_series(1, 2) k join p on p.n = 1 + (l.id * 13 + k * 97) % 5000 where l.id % 3 = 0 and p.id <> l.user_id on conflict do nothing;
insert into public.review_replies (review_id, user_id, body) select r.id, p.id, 'Yes, exactly this.' from public.reviews r cross join generate_series(1, 2) k join p on p.n = 1 + (r.id * 11 + k * 401) % 5000;
insert into private.notices (user_id, kind, reply_id) select r.user_id, 'review_reply', x.id from public.review_replies x join public.reviews r on r.id = x.review_id on conflict do nothing;
insert into public.favourites (user_id, title_id, added_at) select p.id, t.id, now() - random() * interval '300 days' from p, generate_series(1, 5) k, t where t.tmdb_id = 1 + (p.n * 31 + k * 97) % 4000 on conflict do nothing;
insert into public.want_list (user_id, title_id, added_at) select p.id, t.id, now() from p, generate_series(1, 30) k, t where t.tmdb_id = 1 + (p.n * 17 + k * 131) % 4000 on conflict do nothing;
insert into public.want_list (user_id, title_id) select p.id, t.id from p, t where p.n = 1 and t.tmdb_id <= 1900 on conflict do nothing;
insert into public.follows (follower_id, followed_id, at) select a.id, b.id, now() from p a, generate_series(1, 25) k, p b where b.n = 1 + (a.n * 13 + k * 211) % 5000 and a.n <> b.n on conflict do nothing;
insert into public.follows (follower_id, followed_id) select a.id, b.id from p a, p b where (a.n = 1 and b.n between 2 and 1000) or (b.n = 1 and a.n > 1000) on conflict do nothing;
insert into public.matches (asker_id, other_id, agreed_at) select a.id, b.id, now() from p a, p b where a.n = 1 and b.n between 2 and 60;
insert into public.lists (user_id, name, is_public, shared_at) select id, 'List of ' || n, n % 2 = 0, now() - random() * interval '300 days' from p, generate_series(1, 3);
insert into public.list_items (list_id, title_id, place) select l.id, t.id, k from public.lists l, generate_series(1, 20) k, t where t.tmdb_id = 1 + (l.id * 7 + k * 53) % 4000 on conflict do nothing;
insert into public.rooms (title_id, media_type, season_number, episode_number, status, opened_at)
  select id, media_type, case media_type when 'tv' then 1 end, case media_type when 'tv' then 1 end, 'open', now() - random() * interval '30 days' from t where tmdb_id <= 300;
insert into public.messages (room_id, user_id, body, created_at)
  select r.id, p.id, 'Did you catch what was on the radio in that scene?', now() - random() * interval '30 days' from generate_series(1, 250000) k join p on p.n = 1 + k % 5000 join public.rooms r on r.id = (select min(id) from public.rooms) + floor(300 * ((k * 7919) % 250000 / 250000.0) ^ 2)::int;
update public.messages set poll = array['Yes', 'No', 'Bits of it'] where id % 25 = 0;
insert into public.message_votes (message_id, user_id, choice) select m.id, p.id, 1 + (p.n % 3) from (select id from public.messages where poll is not null order by id desc limit 300) m, p where p.n <= 400;
insert into public.nights (room_id, planned_by, starts_at) select r.id, p.id, now() + (r.id % 700) * interval '1 hour' - interval '2 hours' from public.rooms r join p on p.n = r.id % 5000 + 1;
insert into public.night_going (night_id, user_id) select n.id, p.id from public.nights n join p on p.n = 1 or p.n % 170 = n.id % 170;
insert into public.message_reactions (message_id, user_id, emoji) select m.id, p.id, '🔥' from (select id from public.messages where id % 40 = 0) m join p on p.n % 1000 = m.id % 1000;
insert into public.room_warnings (room_id, user_id) select r.id, p.id from public.rooms r, p where p.n <= 40;
insert into public.room_reads (user_id, room_id, last_id) select p.id, r.id, 100000 from public.rooms r, p where p.n <= 40;
insert into private.notices (user_id, kind, message_id, at) select p.id, 'reply', m.id, now() - random() * interval '80 days' from public.messages m join p on p.n = 1 + m.id % 5000 where m.id % 5 = 0;
insert into private.notices (user_id, kind, message_id, at) select p.id, 'reply', m.id, now() - random() * interval '50 days' from public.messages m, p where p.n = 1 and m.id % 300 = 1 on conflict do nothing;
insert into private.action_log (user_id, action, at) select p.id, 'vote', now() - random() * interval '1 day' from p, generate_series(1, 30);
insert into public.reports (reporter_id, target_type, target_id, reason) select p.id, 'review', r.id::text, 'spam' from public.reviews r join p on p.n = 1 + r.id % 5000 where r.id % 200 = 0;
insert into public.audit_log (actor_id, action, target_table, target_id, before, after) select p.id, 'update', 'reviews', k::text, '{"status": "visible"}', '{"status": "removed"}' from generate_series(1, 60000) k join p on p.n = 2;`, DB);
  sql("vacuum analyze;", DB);
  const sizes = sql("select (select count(*) from public.profiles), (select count(*) from public.seen), (select count(*) from public.reviews), (select count(*) from public.review_votes), (select count(*) from public.messages), pg_size_pretty(pg_database_size('crowd'))", DB)[0];
  console.log(`Made ${sizes[0]} people, ${sizes[1]} seen marks, ${sizes[2]} reviews, ${sizes[3]} votes and ${sizes[4]} messages (${sizes[5]}) in ${Math.round((Date.now() - t) / 1000)} seconds.\n`);

  const [[me]] = sql("select id from public.profiles where username = 'person_1'", DB), [[boss]] = sql("select id from public.profiles where username = 'person_2'", DB);
  const [[room]] = sql("select room_id from public.messages group by 1 order by count(*) desc limit 1", DB);
  const ids = `array[${Array.from({ length: 60 }, (_, i) => i * 4 + 1)}]`;
  const asked = { // as the busiest person; the last few as staff
    "home: seen marks": `seen_among('movie', ${ids})`, "home: open rooms": "open_rooms()", "rooms: where you've been": "rooms_been()", "home: rooms for what you've seen": "my_rooms()", "home: film rooms": `film_rooms(${ids})`, "home: up next": "my_shows(12)", "home: suggestions": "my_likes(12)", "home: following": "my_feed(40, 0)",
    "every page: bell": "bell_count()", "every page: notices": "my_notices()", "title: score": "title_score('movie', 1, null)", "title: reviews": "list_reviews('movie', 1, null, 'top', 10, 0)", "title: newest": "list_reviews('movie', 1, null, 'new', 10, 0)",
    "title: late page": "list_reviews('movie', 1, null, 'top', 10, 3000)", "title: replies": "list_replies(1)", "title: rooms": "room_states('movie', 1, null)", "title: nights": "list_nights('movie', 1, null)", "nights": "list_nights()", "title: from the room": "room_highlights('movie', 2, null)", "title: my lists": "lists_for('movie', 1)", "my list": "my_seen(49, 0)", "my list, page 40": "my_seen(49, 1920)", "want list": "my_wants()",
    "profile": "public_profile('person_3')", "profile: reviews": "profile_reviews('person_1', 10, 0)", "profile: seen": "profile_seen('person_3', 49, 0)", "profile: lists": "lists_of('person_1')", "a list": "get_list(3)", "actors followed": "my_stars()", "person: following": "follows_star(5)", "taste match": "taste_with('person_2')", "taste matches": "my_tastes()", "add to a list": "lists_for('movie', 1)", "following, page 5": "my_feed(21, 80)", "picking together": "my_matches()", "picking together: titles": "both_want('person_2')", "followers": "my_people(true)",
    "notifications": "my_bell()", "room": `room_info(${room})`, "room: messages": `list_messages(${room}, null)`, "room: names": `room_names(${room})`, "my list": "my_seen(48, 0)", "my list: by title": "my_seen(48, 0, 'title')", "my list: search": "my_seen(48, 0, 'rating', 'film 1')", "all-time stats": "my_all_time()", "your year": "my_year(extract(year from now())::int)", "your diary": "my_diary(current_date - 40)", "title: my dates": "my_dates('movie', 1, null)", "your data": "my_data()",
    "staff: overview": "mod_overview()", "staff: reviews": "mod_queue(false)", "staff: messages": "mod_messages()", "staff: lists": "mod_lists()", "staff: log": "mod_log(null)", "staff: people": "find_people('person_4')", "staff: one person": "person_card('person_1')",
  };
  const ask = (name) => {
    const who = name.startsWith("staff") ? boss : me, q = `select count(*) from (select * from public.${asked[name]}) x`;
    const text = `set role authenticated; select set_config('request.jwt.claims', '{"sub":"${who}","role":"authenticated"}', false);\n\\timing on\n${`${q};\n`.repeat(5)}`;
    const r = spawnSync("docker", ["exec", "-i", BOX, "psql", "-U", "supabase_admin", "-d", DB, "-Atq"], { input: text, encoding: "utf8", windowsHide: true });
    if (/ERROR/.test(r.stderr)) throw new Error(`${name}: ${r.stderr}`);
    return [...r.stdout.matchAll(/Time: ([\d.]+) ms/g)].map((m) => Number(m[1])).sort((a, b) => a - b)[2];
  };
  const times = Object.keys(asked).map((name) => [name, ask(name)]).sort((a, b) => b[1] - a[1]);
  for (const [name, ms] of times) console.log(`${ms.toFixed(1).padStart(8)} ms  ${name}${ms > limit(name) ? "   <- slow" : ""}`);
  const slow = times.filter(([name, ms]) => ms > limit(name));
  console.log(slow.length ? `\n${slow.length} too slow.` : `\nEvery page's questions are answered in under ${SLOW} ms, and the two rare ones in under ${RARE} ms.`);
  if (process.argv.includes("--keep")) process.exit(0);
  process.exitCode = slow.length ? 1 : 0;
} finally {
  rmSync(folder, { recursive: true, force: true });
  if (!process.argv.includes("--keep")) drop(DB);
}
