// Compares the online project with what it should be. Only reads, unless you say apply.
//   npm run live                    check everything
//   npm run live -- apply --yes     change the database project's settings to match supabase/live-settings.jsonc
// Needs a file called .env.live (git ignores it): SUPABASE_ACCESS_TOKEN, LIVE_PROJECT_REF and LIVE_SITE_URL.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = dirname(dirname(fileURLToPath(import.meta.url))), SUPABASE = join(HOME, "supabase");
if (existsSync(join(HOME, ".env.live"))) process.loadEnvFile(join(HOME, ".env.live"));
const { SUPABASE_ACCESS_TOKEN: token, LIVE_PROJECT_REF: ref, LIVE_SITE_URL: site } = process.env;
const API = process.env.LIVE_API ?? "https://api.supabase.com";

/** The settings file, without its comments, and with email templates read in. */
export function wanted(address) {
  const text = readFileSync(join(SUPABASE, "live-settings.jsonc"), "utf8").replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (_, quoted) => quoted ?? "");
  const all = JSON.parse(text);
  for (const [k, v] of Object.entries(all.auth)) if (typeof v === "string" && v.startsWith("file:")) all.auth[k] = readFileSync(join(SUPABASE, v.slice(5)), "utf8");
  all.auth.site_url = address;
  return all;
}
const same = (a, b) => (typeof a === "string" && typeof b === "string" ? a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim() : a === b);
/** What differs, by name. */
export const differences = (want, have) => Object.entries(want).filter(([k, v]) => !same(v, have?.[k])).map(([k, v]) => ({ name: k, want: v, have: have?.[k] }));

async function ask(path, method = "GET", body) {
  const res = await fetch(`${API}/v1/projects/${ref}${path}`, { method, signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path} was answered with ${res.status}`);
  const text = await res.text(); // some changes are answered with nothing
  return text ? JSON.parse(text) : null;
}
const PLACES = { auth: "/config/auth", realtime: "/config/realtime", postgrest: "/postgrest" };
const short = (v) => (typeof v === "string" && v.length > 60 ? `${v.length} characters` : JSON.stringify(v) ?? "nothing");

async function main() {
  const missing = Object.entries({ SUPABASE_ACCESS_TOKEN: token, LIVE_PROJECT_REF: ref, LIVE_SITE_URL: site }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Nothing is online yet, or .env.live is missing ${missing.join(", ")}.`);
  const address = site.replace(/\/$/, "");
  if (!address.startsWith("https://")) throw new Error("LIVE_SITE_URL has to start with https://");
  const want = wanted(address), apply = process.argv[2] === "apply";
  if (apply && !process.argv.includes("--yes")) throw new Error("This changes the live project. Run it without apply first to see what differs, then add --yes.");
  let bad = 0;
  const say = (ok, text) => { if (!ok) bad++; console.log(`${ok ? "ok   " : "FIX  "}${text}`); };
  const trying = async (what, job) => { try { await job(); } catch (error) { say(false, `${what}: couldn't check, ${error.message}`); } };

  for (const [part, path] of Object.entries(PLACES)) await trying(part, async () => {
    let off = differences(want[part], await ask(path));
    if (apply && off.length) {
      await ask(path, "PATCH", Object.fromEntries(off.map((d) => [d.name, d.want])));
      console.log(`     changed in ${part}: ${off.map((d) => d.name).join(", ")}`);
      off = differences(want[part], await ask(path)); // read back, not assumed
    }
    for (const d of off) say(false, `${part}: ${d.name} is ${short(d.have)}, and should be ${short(d.want)}`);
    if (!off.length) say(true, `${part}: all ${Object.keys(want[part]).length} settings match`);
  });
  await trying("email", async () => say(!!(await ask("/config/auth")).smtp_host, "email: your own sending service is connected, so codes reach everyone"));
  await trying("connections", async () => say((await ask("/ssl-enforcement")).currentConfig?.database === true, "connections: the database only accepts encrypted ones"));
  await trying("database", async () => {
    const mine = readdirSync(join(SUPABASE, "migrations")).map((f) => f.split("_")[0]).sort(), there = new Set((await ask("/database/migrations")).map((m) => m.version));
    const left = mine.filter((v) => !there.has(v));
    say(!left.length, left.length ? `database: ${left.length} of ${mine.length} changes aren't there yet, from ${left[0]}` : `database: all ${mine.length} changes are in`);
  });
  await trying("backups", async () => {
    const { pitr_enabled: always, backups = [] } = await ask("/database/backups"), last = Math.max(0, ...backups.filter((b) => b.status === "COMPLETED").map((b) => Date.parse(b.inserted_at) || 0));
    say(always || Date.now() - last < 2 * 86_400_000, always || last ? `backups: the newest is from ${always ? "minutes ago" : new Date(last).toISOString().slice(0, 10)}` : "backups: the host isn't keeping any. Its free plan doesn't");
  });
  await trying("invites", async () => say((await ask("/database/query/read-only", "POST", { query: "select invite_only from public.moderation_settings" }))[0]?.invite_only === true, "invites: joining is by invite only"));
  await trying("site", async () => {
    const res = await fetch(`${address}/health`, { redirect: "manual", signal: AbortSignal.timeout(20_000) }), said = await res.json().catch(() => ({}));
    say(res.ok && said.what === "all", `site: ${res.ok && said.what === "all" ? "it's up, and so are the database and the daily job" : `/health answered ${res.status} ${said.what ?? ""}`}`);
  });
  // While joining is by invite, search engines are asked to stay away.
  await trying("search engines", async () => {
    const [row] = await ask("/database/query/read-only", "POST", { query: "select invite_only from public.moderation_settings" });
    const res = await fetch(`${address}/terms`, { redirect: "manual", signal: AbortSignal.timeout(20_000) }), away = /noindex/.test(res.headers.get("x-robots-tag") ?? "");
    say(res.ok && (away || row?.invite_only === false), `search engines: ${!res.ok ? `/terms answered ${res.status}` : away ? "asked not to list the site. Set SEENZONE_LISTED to 1 when it opens to everyone" : "they can list the site"}`);
    const words = await res.text(), picture = /property="og:image" content="([^"]+)"/.exec(words)?.[1];
    say(!!picture?.startsWith(`${address}/`), `link previews: the picture is at ${picture ?? "no address"}${picture?.startsWith(`${address}/`) ? "" : `. Set SITE_URL to ${address} and rebuild`}`);
    say(res.ok && !/hasn(?:'|&#x27;|&apos;)t been named yet/.test(words), "complaints: somebody is named as the person who answers them (COMPLAINTS_NAME)");
  });
  console.log(bad ? `\n${bad} to fix.` : "\nEverything is as it should be.");
  if (bad) process.exitCode = 1;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
