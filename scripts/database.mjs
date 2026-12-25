// Small helpers for talking to the local database inside Docker.
import { spawn, spawnSync } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";

export const BOX = "supabase_db_seenzone";
const PG = ["exec", "-i", BOX];

export function running() {
  return spawnSync("docker", ["inspect", "-f", "{{.State.Running}}", BOX], { encoding: "utf8", windowsHide: true }).stdout?.trim() === "true";
}
/** Runs SQL as the database's own administrator and gives back plain rows. */
export function sql(text, db = "postgres") {
  const r = spawnSync("docker", [...PG, "psql", "-U", "supabase_admin", "-d", db, "-v", "ON_ERROR_STOP=1", "-AtqF", "\t"], { input: text, encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr?.trim() || "The database didn't answer.");
  return r.stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => l.split("\t"));
}
async function run(args, { from, to } = {}) {
  const p = spawn("docker", [...PG, ...args], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let errors = "", out = "";
  p.stderr.on("data", (d) => { errors += d; });
  const ended = new Promise((done, fail) => { p.on("error", fail); p.on("close", done); });
  // If the program stops early, the file we're feeding it has nowhere to go. Its exit code says why.
  const feed = from ? pipeline(createReadStream(from), p.stdin).catch(() => {}) : p.stdin.end();
  if (to) await pipeline(p.stdout, createWriteStream(to)); else p.stdout.on("data", (d) => { out += d; });
  await feed;
  return { code: await ended, errors, out };
}
export const dump = (to, ...extra) => run(["pg_dump", "-U", "supabase_admin", "-Fc", ...extra, "postgres"], { to });
export const restore = (from, db, ...extra) => run(["pg_restore", "-U", "supabase_admin", "-d", db, ...extra], { from });
export const contents = (from) => run(["pg_restore", "-l"], { from });

/** How many rows each of our tables holds. */
export function counts(db) {
  const tables = sql("select format('%I.%I', schemaname, tablename) from pg_tables where schemaname in ('public', 'private', 'auth') order by 1", db).flat();
  return Object.fromEntries(sql(tables.map((t) => `select '${t}', count(*) from ${t}`).join(" union all ") + ";", db).map(([t, n]) => [t, Number(n)]));
}
export const version = (db) => sql("select max(version) from supabase_migrations.schema_migrations", db)[0][0];
export function fresh(db) { sql(`drop database if exists ${db} with (force);`); sql(`create database ${db} template template0;`); }
export const drop = (db) => sql(`drop database if exists ${db} with (force);`);

// A practice copy can't have everything the real one has: some extensions only work in one database.
const EXPECTED = /pg_cron|cron\.|event trigger|pgsodium|vault|pg_net|publication|supabase_functions|extension|graphql|pg_tle/i;
export const surprises = (errors) => errors.split("\n").filter((l) => /error:/i.test(l) && !/errors ignored/.test(l) && !EXPECTED.test(l));

/** Swaps everything in our tables for what's in the file. Take a copy first. */
export async function load(file, db) {
  sql(`do $$ declare t text; begin
    set local session_replication_role = replica;
    select string_agg(format('%I.%I', schemaname, tablename), ', ') into t from pg_tables where schemaname in ('public', 'private', 'auth') and tablename <> 'schema_migrations';
    execute 'truncate ' || t || ' cascade';
  end $$;`, db);
  // Only rows, and not the sign-in service's own note of its version.
  const list = (await contents(file)).out.split("\n").filter((l) => / (TABLE DATA|SEQUENCE SET) (public|private|auth) /.test(l) && !/ schema_migrations /.test(l)).join("\n");
  const kept = spawnSync("docker", [...PG, "sh", "-c", "cat > /tmp/restore.list"], { input: list, encoding: "utf8", windowsHide: true });
  if (kept.status !== 0) throw new Error(kept.stderr);
  const r = await restore(file, db, "--data-only", "--disable-triggers", "--single-transaction", "--exit-on-error", "-L", "/tmp/restore.list");
  if (r.code !== 0) throw new Error(r.errors);
}
