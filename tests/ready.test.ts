// The parts of going online that don't need a database.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { addressOf, counter, groupOf } from "../lib/address.ts";
import { shorten, siteAddress } from "../lib/share.ts";
import { isNoise, placeOf, scrub, wordsOf } from "../lib/scrub.ts";
import { codeFor, keyFrom, lock, newKey, unlock } from "../scripts/lockbox.mjs";
import { differences, wanted } from "../scripts/live.mjs";

test("visitors are told apart by the address the host adds, not one they write themselves", () => {
  const from = (v: string | null) => addressOf({ get: () => v });
  assert.equal(from("203.0.113.9"), "203.0.113.9");
  assert.equal(from("1.1.1.1, 203.0.113.9"), "203.0.113.9");
  assert.equal(from("::ffff:203.0.113.9"), "203.0.113.9");
  assert.equal(from(null), "unknown");
  assert.equal(groupOf("203.0.113.9"), "203.0.113.9");
  assert.equal(groupOf("2001:db8:1:2:aaaa::1"), groupOf("2001:0DB8:0001:0002:ffff:1:2:3"));
  assert.notEqual(groupOf("2001:db8:1:2::1"), groupOf("2001:db8:1:3::1"));
  assert.equal(groupOf("::1"), "0:0:0:0::/64");
});
test("one eager visitor is slowed down, others aren't, and it wears off", () => {
  const may = counter(3, 1000, 3);
  assert.deepEqual([1, 2, 3, 4].map(() => may("a", 0)), [true, true, true, false]);
  assert.equal(may("b", 0), true);
  assert.equal(may("a", 999), false);
  assert.equal(may("a", 1000), true);
  for (const who of ["c", "d", "e", "f"]) assert.equal(may(who, 1000), true); // full, so the oldest is forgotten and nobody is locked out
});
test("problem notes don't hold anything personal", () => {
  const said = scrub(`mail to asha.k@example.co.in from 203.0.113.9 and 2001:db8::1:2:3 code 48201937 key sb_secret_abc user 1b4e28ba-2fa1-11d2-883f-0016d3cca427 at https://x.supabase.co/auth?token=abc Key (email)=(asha@example.com) exists`);
  for (const secret of ["asha", "203.0", "2001", "48201937", "sb_secret", "1b4e28ba", "token", "abc"]) assert.ok(!said.includes(secret), `${secret} in: ${said}`);
  assert.equal(scrub("Invalid time 12:30 on page 404"), "Invalid time 12:30 on page 404");
  assert.equal(wordsOf({ message: "canceling statement", code: "57014" }), "canceling statement (57014)");
  assert.equal(wordsOf(Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } })), "fetch failed because ECONNREFUSED");
  assert.equal(placeOf("/movie/603?from=x"), "/movie/[id]");
  assert.equal(placeOf("/user/asha_k"), "/user/[name]");
  assert.equal(placeOf("/complaint/abcdefghjkmnpqrstuvwxyz2"), "/complaint/[code]");
  assert.equal(placeOf("/mod/people/asha_k?from=review:1"), "/mod/people/[name]");
  assert.ok(isNoise({ digest: "NEXT_REDIRECT;replace;/x" }) && isNoise(Object.assign(new Error("x"), { name: "AbortError" })) && isNoise(new Error("Invalid Server Actions request.")) && !isNoise(new Error("x")) && !isNoise(null));
});
test("a locked backup opens with its code and nothing else, and shows any damage", async () => {
  const dir = mkdtempSync(join(tmpdir(), "seenzone-")), at = (n: string) => join(dir, n), body = Buffer.alloc(300_000, "film ");
  try {
    writeFileSync(at("a"), body);
    const key = newKey(), code = codeFor(key), facts = { rows: { "public.seen": 2 } };
    assert.match(code, /^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
    assert.deepEqual(keyFrom(code.toLowerCase().replace(/-/g, " ").replace(/0/g, "o").replace(/1/g, "l")), key);
    assert.throws(() => keyFrom("ABCD"), /13 groups/);
    await lock(at("a"), facts, at("b"), key);
    assert.ok(!readFileSync(at("b")).includes("film film") && !readFileSync(at("b")).includes("public.seen"));
    assert.deepEqual(await unlock(at("b"), at("c"), keyFrom(code)), facts);
    assert.ok(readFileSync(at("c")).equals(body));
    await assert.rejects(unlock(at("b"), at("d"), newKey()), /doesn't open this file/);
    const bent = readFileSync(at("b")); bent[200_000] ^= 1; writeFileSync(at("e"), bent);
    await assert.rejects(unlock(at("e"), at("d"), key), /damaged/);
    writeFileSync(at("f"), readFileSync(at("b")).subarray(0, 200_000));
    await assert.rejects(unlock(at("f"), at("d"), key), /damaged/);
    await assert.rejects(unlock(at("a"), at("d"), key), /isn't a locked/);
    assert.ok(!readdirSync(dir).includes("d"));
  } finally { rmSync(dir, { recursive: true }); }
});

test("previews get the site's real address", () => {
  assert.equal(siteAddress({ SITE_URL: "https://films.example", VERCEL_URL: "a.vercel.app" }).href, "https://films.example/");
  assert.equal(siteAddress({ VERCEL_URL: "a.vercel.app" }).href, "https://a.vercel.app/");
  assert.equal(siteAddress({}).href, "http://localhost:3100/");
  assert.equal(shorten("one two three", 9), "one two…");
});

const want = wanted("https://films.example");
test("the online settings are strict, and nothing like this computer's", () => {
  assert.ok(want.auth.smtp_max_frequency >= 60 && want.auth.rate_limit_verify <= 30 && want.auth.mailer_otp_exp <= 900 && want.auth.mailer_otp_length >= 8);
  assert.ok(want.auth.security_sb_forwarded_for_enabled && want.realtime.private_only && !want.auth.mailer_autoconfirm);
  assert.match(want.auth.mailer_templates_magic_link_content, /\{\{ \.Token \}\}/);
  assert.deepEqual(differences({ a: 1, b: "x  y" }, { a: 2, b: "x y\n", c: 3 }), [{ name: "a", want: 1, have: 2 }]);
});
test("the online check finds loose settings, and only changes them when told to", async () => {
  const live: Record<string, Record<string, unknown>> = { "/config/auth": { ...want.auth, smtp_max_frequency: 5, smtp_host: "mail.example", smtp_pass: "hush-hush" }, "/config/realtime": { private_only: false }, "/postgrest": { ...want.postgrest } };
  const changes: [string, unknown][] = [], versions = readdirSync("supabase/migrations").map((f) => ({ version: f.split("_")[0] }));
  let body = "";
  const server = createServer(async (req, res) => {
    body = ""; for await (const c of req) body += c;
    if (req.headers.authorization !== "Bearer pretend") { res.writeHead(401); return res.end(); }
    const path = req.url!.replace("/v1/projects/pretendref", "");
    if (req.method === "PATCH") { changes.push([path, JSON.parse(body)]); Object.assign(live[path], JSON.parse(body)); res.writeHead(204); return res.end(); }
    const say = live[path] ?? { "/ssl-enforcement": { currentConfig: { database: true } }, "/database/migrations": versions.slice(1), "/database/query/read-only": [{ invite_only: true }], "/database/backups": { backups: [] } }[path];
    res.writeHead(say ? 200 : 404); res.end(JSON.stringify(say));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const run = (...args: string[]) => new Promise<{ code: number | null; out: string }>((done) => {
    const p = spawn(process.execPath, ["scripts/live.mjs", ...args], { env: { ...process.env, LIVE_API: `http://127.0.0.1:${(server.address() as { port: number }).port}`, SUPABASE_ACCESS_TOKEN: "pretend", LIVE_PROJECT_REF: "pretendref", LIVE_SITE_URL: "https://films.example" } });
    let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; }); p.on("close", (code) => done({ code, out }));
  });
  try {
    const first = await run();
    assert.equal(first.code, 1);
    assert.match(first.out, /FIX {2}auth: smtp_max_frequency is 5, and should be 60/);
    assert.match(first.out, /FIX {2}realtime: private_only is false/);
    assert.match(first.out, /FIX {2}database: 1 of \d+ changes aren't there yet/);
    assert.match(first.out, /FIX {2}backups/);
    assert.match(first.out, /ok {3}invites/);
    assert.ok(!first.out.includes("hush-hush"));
    assert.match((await run("apply")).out, /add --yes/);
    assert.equal(changes.length, 0);
    assert.match((await run("apply", "--yes")).out, /ok {3}auth: all \d+ settings match\n[\s\S]*ok {3}realtime/);
    assert.deepEqual(changes, [["/config/auth", { smtp_max_frequency: 60 }], ["/config/realtime", { private_only: true }]]);
  } finally { server.close(); }
});
