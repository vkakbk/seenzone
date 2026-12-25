import { expect, test, type Page } from "@playwright/test";

const INBOX = "http://127.0.0.1:57724/api/v1";
const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function codeFor(email: string, page: Page): Promise<string> {
  let code = "";
  await expect(async () => {
    const list = await (await page.request.get(`${INBOX}/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    code = /\d{6}/.exec(list.messages[0]?.Subject ?? "")?.[0] ?? "";
    expect(code).not.toBe("");
  }).toPass({ timeout: 10_000 });
  return code;
}

async function join(page: Page, from = "/join") {
  const name = unique();
  const email = `${name}@example.com`;
  await page.goto(from);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("I'm 18 or older").check();
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Code").fill(await codeFor(email, page));
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.locator(".who")).toHaveText(name);
  return { name, email };
}

test("a stranger finds a film, joins, marks it seen, and can undo it", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Film or show name").fill("local train");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator(".card:visible")).toHaveCount(1);
  await page.getByRole("link", { name: /The Last Local Train/ }).click();
  await page.getByRole("link", { name: "Sign in to mark it seen" }).click();
  await page.getByRole("link", { name: "Join Seenzone" }).click();
  await expect(page).toHaveURL(/next=%2Fmovie%2F1/);
  await join(page, page.url());
  await expect(page).toHaveURL(/\/movie\/1$/);
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByRole("button", { name: "✓ Seen" })).toBeVisible();
  await page.getByRole("link", { name: "My list" }).click();
  await expect(page.locator(".card:visible")).toHaveCount(1);
  await expect(page.locator(".stub:visible")).toHaveText("Seen");
  await page.locator(".card:visible").click();
  await page.getByRole("button", { name: "✓ Seen" }).click();
  await expect(page.getByRole("button", { name: "Mark as seen" })).toBeVisible();
  await page.goto("/seen");
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
});

test("episodes: blurred until tapped, tracked one by one or by season", async ({ page }) => {
  await join(page, "/join?next=/tv/50");
  const cover = page.getByRole("button", { name: "Show spoiler: episode 1" });
  await expect(cover).toBeVisible();
  await cover.click();
  await expect(cover).toHaveCount(0);
  await expect(page.locator(".spoiler[data-open=true] p")).toHaveCSS("filter", "none");
  await page.getByRole("button", { name: "Episode 2 seen" }).click();
  await expect(page.getByText("1 of 3 seen")).toBeVisible();
  await page.getByRole("button", { name: "Mark everything out so far" }).click();
  await expect(page.getByText("2 of 3 seen")).toBeVisible();
  await expect(page.getByRole("button", { name: "Episode 3 seen" })).toHaveCount(0);
  await page.getByRole("link", { name: "Season 2" }).click();
  await expect(page.getByText("0 of 1 seen")).toBeVisible();
  await page.goto("/seen");
  await expect(page.locator(".stub:visible")).toHaveText("2 eps seen");
});

test("region filter shows films in cinemas there and turns off TV and year", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("In cinemas in").selectOption("IN");
  await expect(page.getByLabel("Films or TV")).toBeDisabled();
  await expect(page.getByLabel("Year")).toBeDisabled();
  await page.getByLabel("Show first").selectOption("latest");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.getByRole("heading", { name: "Latest in cinemas in India" })).toBeVisible();
  await expect(page.locator(".card:visible")).toHaveCount(1);
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByRole("heading", { name: "Hot films" })).toBeVisible();
  await expect(page.getByLabel("In cinemas in")).toHaveValue("");
  await page.getByLabel("Films or TV").selectOption("tv");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.getByRole("link", { name: /Harbour Nights/ })).toBeVisible();
});

test("signing out and back in, wrong codes, and taken usernames", async ({ page }) => {
  const { name, email } = await join(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await page.goto("/join");
  await page.getByLabel("Email").fill(`other-${email}`);
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("I'm 18 or older").check();
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText("That username is taken")).toBeVisible();
  await page.waitForTimeout(5500); // the auth server's gap between emails
  await page.goto("/signin");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Code").fill("000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That code is wrong or has expired")).toBeVisible();
  await page.getByLabel("Code").fill(await codeFor(email, page));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".who")).toHaveText(name);
});

test("unreleased, missing and unmatched titles explain themselves; TMDB is credited", async ({ page }) => {
  await page.goto("/movie/4");
  await expect(page.getByText("Not out yet. You can mark it")).toBeVisible();
  await page.goto("/movie/999");
  await expect(page.getByRole("heading", { name: "We can't find that one" })).toBeVisible();
  await page.goto("/?genre=99");
  await expect(page.getByText("Nothing matches all of those filters")).toBeVisible();
  for (const path of ["/", "/movie/1", "/search?q=train", "/signin", "/about"]) {
    await page.goto(path);
    await expect(page.locator("footer")).toContainText("not endorsed or certified by TMDB");
  }
});

test("fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ["/", "/movie/1", "/tv/50", "/join"]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});

test("a dropped connection to TMDB is retried", async ({ page }) => {
  await page.goto("/movie/3");
  await expect(page.getByRole("heading", { name: "Quiet Orbit" })).toBeVisible();
});

test("browse-only preview works without accounts or a database", async ({ page }) => {
  const at = (path: string) => page.goto("http://localhost:3102" + path);
  await at("/");
  await expect(page.locator(".card:visible")).toHaveCount(4);
  await expect(page.getByRole("link", { name: "Join" })).toHaveCount(0);
  await at("/movie/1");
  await expect(page.getByRole("heading", { name: "The Last Local Train" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Sign in/ })).toHaveCount(0);
  await at("/tv/50");
  await expect(page.getByRole("button", { name: "Show spoiler: episode 1" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Sign in/ })).toHaveCount(0);
  for (const path of ["/join", "/signin", "/seen"]) {
    await at(path);
    await expect(page).toHaveURL("http://localhost:3102/");
  }
});

test("pages: <<< << < current > >> >>>, keeping the filters", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/?language=te");
  const pager = page.locator(".pager:visible");
  const go = async (name: string, now: number) => {
    await pager.getByRole("link", { name, exact: true }).click();
    await expect(pager.locator(".current")).toHaveText(String(now));
    if (now > 1) await expect(page).toHaveURL(new RegExp(`language=te&page=${now}$`));
    await expect(pager.locator(".arrow")).toHaveText(["‹‹‹", "‹‹", "‹", "›", "››", "›››"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  };
  await expect(pager.getByRole("link")).toHaveCount(3); // nothing to go back to
  await go("Next page", 2);
  await go("Forward 10 pages", 12);
  await go("Back 10 pages", 2);
  await go("Back 10 pages", 1);
  await go("Last page", 37);
  await expect(pager.getByRole("link")).toHaveCount(3);
  await go("Previous page", 36);
  await go("Forward 10 pages", 37);
  await go("First page", 1);
});
