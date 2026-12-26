import { expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { spawnSync } from "node:child_process";
import { join, passesRules, somewhere, test, unique } from "./join";

const sql = (q: string) => { const r = spawnSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq"], { input: q, encoding: "utf8", windowsHide: true }); expect(r.stderr).toBe(""); return r.stdout.trim(); };
const admin = () => { process.loadEnvFile(".env.local"); return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } }); };

test("asking for codes and guessing them is limited for one visitor, and nobody else", async ({ browser }) => {
  const greedy = somewhere(), page = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": greedy } })).newPage();
  const ask = async (p = page) => { await p.goto("/signin"); await p.getByLabel("Email").fill(`${unique()}@example.com`); await p.getByRole("button", { name: "Email me a code" }).click(); };
  await ask();
  for (let i = 0; i < 20; i++) {
    await page.getByLabel("Code").fill(String(10_000_000 + i));
    await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.getByRole("button", { name: "Sign in", exact: true }).click()]);
    await expect(page.locator(".auth .error")).toHaveText(/wrong or has expired/);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
  }
  await page.getByLabel("Code").fill("12345678");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".auth .error")).toHaveText(/Too many tries/);
  for (let i = 0; i < 9; i++) { await ask(); await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible(); }
  await ask();
  await expect(page.locator(".auth .error")).toHaveText("Too many tries. Wait an hour, then try again.");
  const other = await (await browser.newContext()).newPage();
  await ask(other);
  await expect(other.getByRole("heading", { name: "Check your email" })).toBeVisible();
});

test("asking twice in a row looks the same whether or not there's an account", async ({ page, browser }) => {
  const { email } = await join(page), stranger = await (await browser.newContext()).newPage();
  for (const who of [email, email, `${unique()}@example.com`]) {
    await stranger.goto("/signin");
    await stranger.getByLabel("Email").fill(who);
    await stranger.getByRole("button", { name: "Email me a code" }).click();
    await expect(stranger.getByRole("heading", { name: "Check your email" })).toBeVisible();
  }
});

test("someone opening hundreds of pages a minute is told to slow down", async ({ browser }) => {
  const busy = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": somewhere() } }), page = await busy.newPage();
  const codes: number[] = [];
  for (let i = 0; i < 13; i++) codes.push(...await Promise.all(Array.from({ length: 20 }, () => busy.request.get("/credits?type=movie&id=1").then((r) => r.status()))));
  expect([codes.filter((c) => c === 200).length, codes.filter((c) => c === 429).length]).toEqual([240, 20]);
  expect((await busy.request.get("/search/suggest?q=train")).status()).toBe(200); // typing is counted apart
  expect((await page.goto("/movie/1"))!.status()).toBe(429);
  await expect(page.getByRole("heading", { name: "That's a lot of pages" })).toBeVisible();
  await passesRules(page);
  expect((await page.goto("/rules"))!.status()).toBe(200);
  expect((await (await browser.newContext()).request.get("/movie/1")).status()).toBe(200);
});

test("the check-up page and the daily job", async ({ request }) => {
  expect(await (await request.get("/health")).json()).toEqual({ ok: true, what: "all" });
  expect((await request.get("/daily")).status()).toBe(405);
  sql("create table if not exists private.daily_kept as table private.daily_runs; delete from private.daily_runs;");
  try {
    expect(await (await request.post("/daily")).json()).toMatchObject({ ran: true, finished: true });
    expect(await (await request.post("/daily")).json()).toEqual({ ran: false });
    expect(await (await request.get("/health")).json()).toEqual({ ok: true, what: "all" });
  } finally { sql("delete from private.daily_runs; insert into private.daily_runs table private.daily_kept; drop table private.daily_kept;"); }
  const preview = "http://localhost:3102";
  expect(await (await request.get(`${preview}/health`)).json()).toEqual({ ok: true, what: "browse-only" });
  expect(await (await request.post(`${preview}/daily`)).json()).toEqual({ ran: false });
});

test("when something breaks, a superadmin is told once and can tick it off", async ({ page }) => {
  sql("delete from private.problems where place = 'TMDB' or place like 'browser %';");
  const { name } = await join(page);
  await page.goto("/movie/5000"); // the pretend TMDB fails on this one
  await page.goto("/movie/5000?again");
  await expect(async () => {
    const said = await (await page.request.get("http://127.0.0.1:3199/alerts")).json();
    expect(said.filter((s: string) => s.includes("TMDB"))).toEqual(["Seenzone: something went wrong (TMDB). See Moderate, Problems."]);
  }).toPass();
  await page.goto("/mod?show=problems");
  await expect(page.getByRole("heading", { name: "Moderate" })).toHaveCount(0);

  // And one that only breaks in the browser
  await admin().from("profiles").update({ role: "superadmin" }).eq("username", name);
  await page.goto("/mod");
  await expect(page.getByRole("heading", { name: "Last 7 days" })).toBeVisible();
  await page.evaluate(() => { Object.assign(Intl, { DateTimeFormat: function () { throw new Error("Bad date for asha@example.com"); } }); });
  await page.getByRole("link", { name: "Problems" }).click();
  await expect(page.getByRole("heading", { name: "This page didn't load" })).toBeVisible();
  await expect.poll(() => sql("select count(*) from private.problems where place = 'browser /mod';")).toBe("1");
  await page.goto("/mod?show=problems");
  const mine = page.locator(".queue li").filter({ hasText: "TMDB answered 500" }), theirs = page.locator(".queue li").filter({ hasText: "browser /mod" });
  await expect(mine).toHaveCount(1);
  await expect(theirs).toContainText("Bad date for [email]");
  await expect(theirs).toContainText("could be made up");
  await passesRules(page);
  await page.screenshot({ path: "test-results/problems.png", fullPage: true });
  await mine.getByRole("button", { name: "Tick off" }).click();
  await expect(mine).toHaveCount(0);
  await theirs.getByRole("button", { name: "Tick off" }).click();
  await expect(theirs).toHaveCount(0);
});
