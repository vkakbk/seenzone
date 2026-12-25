// Copies of the database, and proof that they work.
//   node scripts/backup.mjs              make a copy, then test it
//   node scripts/backup.mjs check <file> test an older copy
//   node scripts/backup.mjs restore <file> --yes   put a copy back
//   node scripts/backup.mjs schedule     do this every day (Windows); "unschedule" stops it
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { counts, drop, dump, fresh, load, restore, running, sql, surprises, version } from "./database.mjs";

const HOME = dirname(dirname(fileURLToPath(import.meta.url))), FOLDER = join(HOME, "backups"), KEEP = 14, TASK = "Seenzone daily backup", PRACTICE = "restore_check";
mkdirSync(FOLDER, { recursive: true });
const note = (text) => { const line = `${new Date().toISOString().slice(0, 19).replace("T", " ")}  ${text}`; console.log(line); appendFileSync(join(FOLDER, "log.txt"), line + "\n"); };
const about = (file) => JSON.parse(readFileSync(file + ".json", "utf8"));
const differences = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((t) => a[t] !== b[t]).map((t) => `${t}: ${a[t] ?? "missing"} expected, ${b[t] ?? "missing"} found`);

async function make() {
  const name = `seenzone-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.dump`, file = join(FOLDER, name);
  const facts = { made: new Date().toISOString(), version: version("postgres"), rows: counts("postgres") };
  const r = await dump(file + ".part");
  if (r.code !== 0) { rmSync(file + ".part", { force: true }); throw new Error(r.errors); }
  writeFileSync(file + ".json", JSON.stringify(facts, null, 1));
  renameSync(file + ".part", file); // a half-written file never looks like a finished one
  return file;
}

/** Builds a practice database from the copy, checks every row is there, then practises putting it back. The real one isn't touched. */
async function check(file) {
  const { rows, version: made } = about(file);
  try {
    fresh(PRACTICE);
    const r = await restore(file, PRACTICE), odd = surprises(r.errors);
    if (odd.length) throw new Error(`Parts didn't restore:\n${odd.slice(0, 5).join("\n")}`);
    const lost = differences(rows, counts(PRACTICE));
    if (lost.length) throw new Error(`Rows don't match:\n${lost.join("\n")}`);
    if (version(PRACTICE) !== made) throw new Error("The table layout is from a different version.");
    sql("set session_replication_role = replica; delete from public.seen; delete from public.profiles; delete from auth.users;", PRACTICE);
    await load(file, PRACTICE);
    const still = differences(rows, counts(PRACTICE));
    if (still.length) throw new Error(`Putting it back lost something:\n${still.join("\n")}`);
    sql("select public.public_profile(username) from public.profiles limit 5; select public.open_rooms();", PRACTICE); // and the site's own questions still get answers
    return Object.values(rows).reduce((a, b) => a + b, 0);
  } finally { drop(PRACTICE); }
}

function tidy() {
  const files = readdirSync(FOLDER).filter((f) => /^seenzone-[\d-]+\.dump$/.test(f)).sort().reverse();
  for (const f of files.slice(KEEP)) for (const x of [f, f + ".json"]) rmSync(join(FOLDER, x), { force: true });
  return Math.min(files.length, KEEP);
}

const powershell = (script) => spawnSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", windowsHide: true });
const [what = "make", given, sure] = process.argv.slice(2);
try {
  if (what === "schedule" || what === "unschedule") {
    if (process.platform !== "win32") throw new Error("This only sets up Windows. Elsewhere, run `npm run backup` from cron.");
    const quote = (s) => `'${s.replace(/'/g, "''")}'`;
    const r = powershell(what === "unschedule" ? `Unregister-ScheduledTask -TaskName ${quote(TASK)} -Confirm:$false -ErrorAction Stop` : `
      $a = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ${quote(`--headless "${process.execPath}" "${join(HOME, "scripts", "backup.mjs")}"`)} -WorkingDirectory ${quote(HOME)}
      $t = New-ScheduledTaskTrigger -Daily -At '21:00'
      $s = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
      Register-ScheduledTask -TaskName ${quote(TASK)} -Action $a -Trigger $t -Settings $s -Force -ErrorAction Stop | Out-Null`);
    if (r.status !== 0) throw new Error(r.stderr);
    note(what === "schedule" ? "Daily backups are on, at 9 in the evening or as soon as the computer is next on." : "Daily backups are off.");
  } else if (!running()) {
    note("Skipped: the database isn't running."); // nothing can have changed, so the last copy is still good
  } else if (what === "make") {
    const file = await make(), rows = await check(file), kept = tidy();
    note(`Saved and tested ${basename(file)}: ${rows} rows, ${(statSync(file).size / 1e6).toFixed(1)} MB. Keeping ${kept}.`);
  } else if (what === "check" || what === "restore") {
    const file = resolve(given ?? "");
    if (!given || !existsSync(file) || !existsSync(file + ".json")) throw new Error("Say which file, such as backups/seenzone-2026-12-25-21-00-00.dump. The .json next to it is needed too.");
    if (what === "check") note(`${basename(file)} works: ${await check(file)} rows.`);
    else {
      if (sure !== "--yes") throw new Error("This replaces everything in the database with what's in the file. Stop the site first, then add --yes.");
      if (version("postgres") !== about(file).version) throw new Error(`The file is from layout ${about(file).version} and the database is on ${version("postgres")}. Check out the matching version of the code first.`);
      await check(file);
      const before = await make();
      note(`Kept what was there as ${basename(before)}.`);
      await load(file, "postgres");
      const wrong = differences(about(file).rows, counts("postgres"));
      if (wrong.length) throw new Error(`Put back, but these differ:\n${wrong.join("\n")}`);
      note(`Put back ${basename(file)}.`);
    }
  } else throw new Error(`Unknown: ${what}`);
} catch (error) {
  note(`FAILED: ${error.message}`);
  process.exitCode = 1;
}
