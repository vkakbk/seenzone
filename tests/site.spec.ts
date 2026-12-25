import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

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
  await expect(page.getByRole("heading", { name: "Reviews" })).toHaveCount(0);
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

const review = (page: Page, text: string) => page.locator(".review-list > li:visible", { hasText: text });

test("reviews: write, hide a spoiler, edit, vote, report, moderate", async ({ page, browser }) => {
  test.setTimeout(60_000);
  process.loadEnvFile(".env.local");
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const word = unique(); // tells this run's reviews apart

  // Ann reviews, hiding the twist
  await join(page, "/join?next=/movie/2");
  await expect(page.getByText("Mark it as seen to write a review.")).toBeVisible();
  await page.getByRole("button", { name: "Mark as seen" }).click();
  const box = page.getByLabel("Review Monsoon Heist");
  await box.fill(`${word} loved it. The rain did it`);
  await box.evaluate((el: HTMLTextAreaElement) => { const at = el.value.indexOf("The rain"); el.focus(); el.setSelectionRange(at, el.value.length); });
  await page.getByRole("button", { name: "Hide selected text" }).click();
  await expect(box).toHaveValue(`${word} loved it. >!The rain did it!<`);
  await page.getByRole("button", { name: "Post review" }).click();
  await expect(page.getByRole("heading", { name: "Your review" })).toBeVisible();
  await page.getByRole("button", { name: "Newest" }).or(page.getByRole("link", { name: "Newest" })).click();
  await expect(review(page, word).getByRole("button", { name: "Show spoiler" })).toBeVisible();
  await expect(review(page, word).getByRole("button", { name: /Upvote/ })).toBeDisabled();

  // Bob reads, reveals, votes and reports
  const bob = await (await browser.newContext()).newPage();
  const { name: bobName } = await join(bob, "/join?next=" + encodeURIComponent("/movie/2?sort=new"));
  await admin.from("profiles").update({ created_at: "2026-01-01" }).eq("username", bobName);
  const seenByBob = review(bob, word);
  await seenByBob.getByRole("button", { name: "Show spoiler" }).click();
  await expect(seenByBob.locator("[data-open=true]")).toHaveText("The rain did it");
  await seenByBob.getByRole("button", { name: /Upvote/ }).click();
  await expect(seenByBob.locator(".score")).toHaveText("1");
  await bob.reload();
  await expect(seenByBob.getByRole("button", { name: /Upvote/ })).toHaveAttribute("aria-pressed", "true");
  await seenByBob.getByRole("button", { name: /Report/ }).click();
  await seenByBob.getByLabel("Abuse or hate").check();
  await seenByBob.getByRole("button", { name: "Send report" }).click();
  await expect(seenByBob.getByText("Reported. A moderator will look at it.")).toBeVisible();
  await bob.goto("/mod");
  await expect(bob.getByRole("heading", { name: "We can't find that one" })).toBeVisible();

  // Ann adds a link: it waits
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Edit your review").fill(`${word} watch at https://bad.example/free`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Waiting for a moderator.")).toBeVisible();
  await expect(review(page, word)).toHaveCount(0);

  // Bob becomes a moderator and removes it
  await admin.from("profiles").update({ role: "moderator" }).eq("username", bobName);
  await bob.goto("/mod");
  const item = bob.locator(".queue > li:visible", { hasText: word });
  await expect(item).toContainText("Held by the filter: Link");
  await expect(item).toContainText("Reported once");
  await item.getByRole("button", { name: "Remove" }).click();
  await expect(item).toHaveCount(0);
  await page.goto("/movie/2");
  await expect(page.getByText("A moderator removed your review")).toBeVisible();
  await bob.getByRole("link", { name: "Removed" }).click();
  await expect(item.getByRole("button", { name: "Restore" })).toBeVisible();
});

test("tv reviews belong to a season; visitors read but can't vote", async ({ page, browser }) => {
  const word = unique();
  await join(page, "/join?next=" + encodeURIComponent("/tv/50?season=2"));
  await expect(page.getByText("Mark at least one episode as seen")).toBeVisible();
  await page.getByRole("button", { name: "Episode 1 seen" }).click();
  await page.getByLabel("Review Season 2").fill(`${word} better than the first`);
  await page.getByLabel("The whole review is a spoiler").check();
  await page.getByRole("button", { name: "Post review" }).click();
  await expect(page.getByRole("heading", { name: "Your review" })).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/tv/50?season=2&sort=new");
  await review(visitor, word).getByRole("button", { name: /Show spoiler/ }).click();
  await expect(review(visitor, word)).toContainText("better than the first");
  await review(visitor, word).getByRole("link", { name: "Sign in to upvote" }).click();
  await expect(visitor).toHaveURL(/signin/);
  await visitor.goto("/tv/50?season=1&sort=new");
  await expect(visitor.getByRole("heading", { name: "Reviews of Season 1" })).toBeVisible();
  await expect(review(visitor, word)).toHaveCount(0);
});

test("throwaway emails are turned away", async ({ page }) => {
  await page.goto("/join");
  await page.getByLabel("Email").fill("someone@mailinator.com");
  await page.getByLabel("Username").fill(unique());
  await page.getByLabel("I'm 18 or older").check();
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText("Temporary email addresses don't work here")).toBeVisible();
});
