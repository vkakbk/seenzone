// Copies of the database, and proof that they work.
//   node scripts/backup.mjs              make a copy, then test it
//   node scripts/backup.mjs check <file> test an older copy
//   node scripts/backup.mjs restore <file> --yes   put a copy back
//   node scripts/backup.mjs away <folder>        also keep a locked copy of each one somewhere else; "away off" stops it
//   node scripts/backup.mjs unlock <file> <code> turn a locked copy back into a normal one
//   node scripts/backup.mjs schedule     do this every day (Windows); "unschedule" stops it
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { codeFor, keyFrom, lock, newKey, unlock } from "./lockbox.mjs";
import { counts, drop, dump, fresh, load, restore, running, sql, surprises, version } from "./database.mjs";

const HOME = dirname(dirname(fileURLToPath(import.meta.url))), FOLDER = join(HOME, "backups"), KEEP = 14, TASK = "Seenzone daily backup", PRACTICE = "restore_check", AWAY = join(HOME, "backups", "away.json");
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

function tidy(folder = FOLDER, names = /^seenzone-[\d-]+\.dump$/) {
  const files = readdirSync(folder).filter((f) => names.test(f)).sort().reverse();
  for (const f of files.slice(KEEP)) for (const x of [f, f + ".json"]) rmSync(join(folder, x), { force: true });
  return Math.min(files.length, KEEP);
}

/** A locked copy for a synced folder or another disk. It's read back and unlocked before it counts as done. */
async function sendAway(file) {
  if (!existsSync(AWAY)) return;
  const { folder, key } = JSON.parse(readFileSync(AWAY, "utf8")), to = join(folder, basename(file) + ".locked");
  if (!existsSync(folder)) throw new Error(`The copy is safe here, but ${folder} can't be found, so nothing was put there.`);
  await lock(file, about(file), to + ".part", Buffer.from(key, "hex"));
  await unlock(to + ".part", null, Buffer.from(key, "hex")); // reads all of it and checks nothing changed
  renameSync(to + ".part", to);
  note(`Put a locked copy in ${folder}. Keeping ${tidy(folder, /^seenzone-[\d-]+\.dump\.locked$/)} there.`);
}

const powershell = (script) => spawnSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", windowsHide: true });
const [what = "make", given, sure, ...more] = process.argv.slice(2);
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
  } else if (what === "away") {
    if (given === "off") { rmSync(AWAY, { force: true }); note("Copies are no longer put anywhere else. The ones already there stay."); }
    else {
      const folder = resolve(given ?? "");
      if (!given || !existsSync(folder)) throw new Error("Say which folder, such as one that syncs to your cloud storage, or one on another disk. It has to exist.");
      if (folder.startsWith(HOME)) throw new Error("That's inside this project, so it would be lost along with it.");
      const key = existsSync(AWAY) ? Buffer.from(JSON.parse(readFileSync(AWAY, "utf8")).key, "hex") : newKey();
      writeFileSync(AWAY, JSON.stringify({ folder, key: key.toString("hex") }), { mode: 0o600 });
      const last = readdirSync(FOLDER).filter((f) => /^seenzone-[\d-]+\.dump$/.test(f)).sort().at(-1);
      if (last) await sendAway(join(FOLDER, last));
      // Not through note(), so it never ends up in the log.
      console.log(`\nYour recovery code:\n\n  ${codeFor(key)}\n\nKeep it somewhere that isn't this computer. Without it, nobody can open these copies, including you.`);
    }
  } else if (what === "unlock") {
    const from = resolve(given ?? ""), to = join(FOLDER, basename(from).replace(/\.locked$/, ""));
    if (!given || !existsSync(from) || !from.endsWith(".locked")) throw new Error("Say which file, ending in .locked, and then the recovery code.");
    if (existsSync(to)) throw new Error(`${basename(to)} is in backups already.`);
    const facts = await unlock(from, to + ".part", keyFrom([sure, ...more].join("")));
    writeFileSync(to + ".json", JSON.stringify(facts, null, 1));
    renameSync(to + ".part", to);
    note(`Unlocked ${basename(to)}. Next: npm run backup -- check backups/${basename(to)}`);
  } else if (!running()) {
    note("Skipped: the database isn't running."); // nothing can have changed, so the last copy is still good
  } else if (what === "make") {
    const file = await make(), rows = await check(file), kept = tidy();
    note(`Saved and tested ${basename(file)}: ${rows} rows, ${(statSync(file).size / 1e6).toFixed(1)} MB. Keeping ${kept}.`);
    await sendAway(file);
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
