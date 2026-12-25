// Keeping TMDB's details under six months old.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { admin, ok, person, visitor } from "./helpers.mjs";

const BASE = 510_000_000 + Math.floor(Math.random() * 80_000_000);
const sql = (q) => { const r = spawnSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq"], { input: q, encoding: "utf8", windowsHide: true }); assert.equal(r.stderr, ""); return r.stdout.trim().split("\n").filter(Boolean); };
const film = (n) => admin.rpc("ensure_title", { p_type: "movie", p_tmdb_id: BASE + n, p_name: `Old ${n}`, p_poster: "/old.jpg", p_year: 2020 }).then(ok);
const row = async (n) => (await admin.from("titles").select("name, poster_path, year, refreshed_at, minutes, facts_at").eq("tmdb_id", BASE + n)).data[0];
const stale = async () => ok(await admin.rpc("stale_titles", { p_limit: 100 })).filter((t) => t.id > BASE && t.id < BASE + 20).map((t) => t.id - BASE).sort();

test("every table that points at a title is asked before one is dropped", () => {
  const tables = sql("select distinct c.conrelid::regclass::text from pg_constraint c where c.confrelid = 'public.titles'::regclass and c.contype = 'f';");
  const asked = sql("select prosrc from pg_proc where proname = 'unused';").join(" ");
  assert.ok(tables.length >= 11);
  for (const t of tables) assert.ok(asked.includes(`from public.${t.replace("public.", "")} `), `${t} isn't asked`);
});

test("old titles are looked up again, unused ones go, and one TMDB removed keeps only its name", async () => {
  const p = await person("fresh");
  await Promise.all([1, 2, 3, 4, 5].map(film));
  for (const n of [1, 2, 4, 5]) ok(await admin.rpc("set_want", { p_user: p.id, p_type: "movie", p_tmdb_id: BASE + n, p_on: true }));
  sql(`update public.titles set refreshed_at = now() - interval '151 days', minutes = 90, facts_at = now() where tmdb_id in (${BASE + 1}, ${BASE + 2}, ${BASE + 3}, ${BASE + 5});`);
  assert.deepEqual(await stale(), [1, 2, 5]); // 3 is unused, 4 is recent
  assert.equal(await row(3), undefined);
  assert.deepEqual(await stale(), []); // handed out already, so not again for an hour
  ok(await admin.rpc("refresh_titles", { p_titles: [{ type: "movie", id: BASE + 1, gone: false, name: "New", poster: "/new.jpg", year: 2021 }, { type: "movie", id: BASE + 2, gone: true }] }));
  const [one, two] = [await row(1), await row(2)];
  assert.deepEqual([one.name, one.poster_path, one.year, one.minutes, one.facts_at], ["New", "/new.jpg", 2021, null, null]);
  assert.deepEqual([two.name, two.poster_path, two.year], ["Old 2", null, 2020]);
  assert.ok(Date.now() - Date.parse(one.refreshed_at) < 60_000);
  sql(`update public.titles set tried_at = now() - interval '2 hours' where tmdb_id = ${BASE + 5};`);
  assert.deepEqual(await stale(), [5]); // TMDB didn't answer, so it's tried again
  for (const who of [visitor(), p.db]) { assert.ok((await who.rpc("stale_titles", { p_limit: 5 })).error); assert.ok((await who.rpc("refresh_titles", { p_titles: [] })).error); }
});
