// Starts the local database and writes its addresses to .env.local.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const run = (cmd, stdio) => execSync(cmd, { encoding: "utf8", stdio });
run("npx supabase start", ["ignore", "ignore", "inherit"]);
const status = JSON.parse(run("npx supabase status -o json", ["ignore", "pipe", "ignore"]));

const file = ".env.local";
const values = new Map(
  (existsSync(file) ? readFileSync(file, "utf8") : "").split(/\r?\n/).filter((l) => /^\w+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
values.set("SUPABASE_URL", status.API_URL);
values.set("SUPABASE_PUBLISHABLE_KEY", status.PUBLISHABLE_KEY ?? status.ANON_KEY);
values.set("SUPABASE_SECRET_KEY", status.SECRET_KEY ?? status.SERVICE_ROLE_KEY);
if (!values.has("TMDB_ACCESS_TOKEN")) values.set("TMDB_ACCESS_TOKEN", "");
writeFileSync(file, [...values].map(([k, v]) => `${k}=${v}`).join("\n") + "\n");

console.log("Local database is running and .env.local is ready.");
console.log("Test inbox for sign-in codes: http://127.0.0.1:57724");
if (!values.get("TMDB_ACCESS_TOKEN")) console.log("Still needed: paste your TMDB read access token after TMDB_ACCESS_TOKEN= in .env.local");
