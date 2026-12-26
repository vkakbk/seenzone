// Complaints from anyone, how links look in a chat, search engines, and a room left open in the background.
import { expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { spawnSync } from "node:child_process";
import { join, passesRules, test, unique } from "./join";

const sql = (q: string) => { const r = spawnSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq"], { input: q, encoding: "utf8", windowsHide: true }); expect(r.stderr).toBe(""); return r.stdout.trim(); };
const database = () => { process.loadEnvFile(".env.local"); return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } }); };
const CHAT = { "user-agent": "facebookexternalhit/1.1" };
const tags = (html: string) => Object.fromEntries([...html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)"/g)].map((m) => [m[1], m[2]]));

test("a complaint without an account, answered by an admin", async ({ page, browser }) => {
  const word = unique();
  try {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/contact");
    await page.getByRole("link", { name: "Make a complaint" }).click();
    await page.getByLabel("What's it about?").selectOption("private");
    await page.getByLabel("Where is it?").fill("/review/123");
    await page.getByLabel("What's wrong?").fill(`It gives my address away. ${word}`);
    await page.getByLabel("Your email").fill("asha@example");
    await page.getByRole("button", { name: "Send complaint" }).click();
    await expect(page.locator(".complaint .error")).toHaveText(/doesn't look right/);
    await expect(page.getByLabel("What's wrong?")).toHaveValue(new RegExp(word)); // nothing has to be typed again
    await expect(page.getByLabel("What's it about?")).toHaveValue("private");
    await page.getByLabel("Your email").fill("asha@example.com");
    await page.getByRole("button", { name: "Send complaint" }).click();
    await expect(page.getByRole("heading", { name: "We have your complaint" })).toBeVisible();
    await expect(page).toHaveURL(/\/complaint\/[a-z0-9]{24}$/);
    await expect(page.getByText("asha@example.com")).toHaveCount(0);
    await passesRules(page);
    await page.screenshot({ path: "test-results/complaint.png", fullPage: true });

    const staff = await (await browser.newContext()).newPage(), { name } = await join(staff);
    await staff.goto("/mod?show=complaints");
    await expect(staff.getByRole("heading", { name: "Moderate" })).toHaveCount(0);
    await database().from("profiles").update({ role: "moderator" }).eq("username", name);
    await staff.goto("/mod");
    await expect(staff.getByRole("link", { name: "Complaints", exact: true }).and(staff.locator(".seasons a"))).toHaveCount(0);
    await database().from("profiles").update({ role: "admin" }).eq("username", name);
    await staff.goto("/mod");
    await staff.locator(".seasons").getByRole("link", { name: "Complaints" }).click();
    const it = staff.locator(".queue li").filter({ hasText: word });
    await expect(it).toContainText("It shares something private about me");
    await expect(it.getByRole("link", { name: "/review/123" })).toHaveAttribute("href", "/review/123");
    await expect(it.getByRole("link", { name: "asha@example.com" })).toHaveAttribute("href", /^mailto:asha@example\.com\?subject=/);
    await passesRules(staff);
    await staff.screenshot({ path: "test-results/complaints.png", fullPage: true });
    await it.getByLabel("Your answer").fill("The review has been removed.");
    await it.getByRole("button", { name: "We acted on it" }).click();
    await expect(it).toHaveCount(0);
    await staff.getByRole("link", { name: "Already answered" }).click();
    await expect(it).toContainText(`Acted on, by ${name}: The review has been removed.`);

    await page.reload();
    await expect(page.getByRole("heading", { name: "We've answered your complaint" })).toBeVisible();
    await expect(page.getByText("The review has been removed.")).toBeVisible();
    expect((await page.goto("/complaint/abcdefghjkmnpqrstuvwxyz2"))!.status()).toBeLessThan(500);
    await expect(page.getByRole("heading", { name: "We have your complaint" })).toHaveCount(0);
  } finally { sql(`delete from private.complaints where words like '%${word}%';`); }
});

test("a link pasted into a chat shows the film, and search engines are asked to stay away", async ({ request }) => {
  const get = async (path: string, host = "") => { const r = await request.get(host + path, { headers: CHAT }); return { html: await r.text(), away: r.headers()["x-robots-tag"] }; };
  const film = await get("/movie/1"), seen = tags(film.html);
  expect(seen["og:title"]).toMatch(/^The Last Local Train \(\d{4}\)$/);
  expect(seen["og:site_name"]).toBe("Seenzone");
  expect(seen["og:description"]).toBeTruthy();
  expect(film.away).toBe("noindex, nofollow");
  const home = tags((await get("/")).html);
  expect(home["og:image"]).toMatch(/\/opengraph-image/);
  expect(home["og:image:width"]).toBe("1200");
  expect((await request.get(new URL(home["og:image"]).pathname)).headers()["content-type"]).toBe("image/png");
  expect(tags((await get("/join?invite=ABC")).html)["og:title"]).toBe("You&#x27;re invited to Seenzone");
  for (const path of ["/", "/movie/1", "/complaint", "/terms"]) expect((await get(path, "http://localhost:3102")).away).toBe("noindex, nofollow");
  expect(await (await request.get("/robots.txt")).text()).not.toContain("Disallow"); // or they couldn't read that they should stay away
});

test("a tab nobody looks at stops listening after five minutes, and catches up when they're back", async ({ page }) => {
  const admin = database(), film = 500_000_000 + Math.floor(Math.random() * 400_000_000), username = unique();
  const { data } = await admin.auth.admin.createUser({ email: `${username}@example.com`, email_confirm: true, user_metadata: { username, adult_confirmed: true } });
  const id = data.user!.id;
  await admin.rpc("mark_seen", { p_user: id, p_type: "movie", p_tmdb_id: film, p_name: `Quiet Tab ${film}`, p_poster: null, p_year: 2026, p_season: null, p_episodes: null });
  await admin.rpc("ask_for_room", { p_user: id, p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null });
  const { data: r } = await admin.from("rooms").select("id, titles!inner(tmdb_id)").eq("titles.tmdb_id", film).single();
  sql(`update public.rooms set status = 'open', opened_at = now(), slow_seconds = 0 where id = ${r!.id};`);
  const say = async (body: string) => expect((await admin.rpc("post_message", { p_user: id, p_room: r!.id, p_body: body, p_hold_reason: null })).error).toBeNull();
  const look = (state: "hidden" | "visible") => page.evaluate((s) => { Object.defineProperty(document, "visibilityState", { value: s, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, state);
  let lines = 0; // live connections open now
  page.on("websocket", (ws) => { lines++; ws.on("close", () => lines--); });
  await join(page, `/join?next=/room/${r!.id}`);
  await page.clock.install();
  await page.getByRole("button", { name: "Spoil it, let me in" }).click();
  await expect(page.locator("textarea")).toBeVisible();
  await expect(async () => { await say(`hello ${Math.random()}`); await expect(page.locator(".msg:visible").last()).toContainText("hello", { timeout: 1500 }); }).toPass();
  await look("hidden");
  await page.clock.runFor(60_000);
  await say("one minute away");
  await expect(page.getByText("one minute away")).toBeVisible(); // still listening
  await page.clock.runFor(5 * 60_000);
  await expect.poll(() => lines).toBe(0);
  await page.waitForTimeout(700); // those minutes took no time at all, so a request from before may still be on its way
  await say("six minutes away");
  await page.waitForTimeout(1500);
  await expect(page.getByText("six minutes away")).toHaveCount(0);
  expect(lines).toBe(0);
  await look("visible");
  await expect(page.getByText("six minutes away")).toBeVisible();
  await expect.poll(() => lines).toBe(1);
  await page.clock.runFor(2000);
  await expect(async () => { await say("back and live"); await expect(page.getByText("back and live").first()).toBeVisible({ timeout: 1500 }); }).toPass();
  const preview = tags(await (await page.request.fetch(`/room/${r!.id}`, { headers: { ...CHAT, cookie: "" } })).text());
  expect(preview["og:title"]).toBe(`Quiet Tab ${film}: chat room`);
});
