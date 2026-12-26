import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { codeFor, join, passesRules, test, unique } from "./join";

/** Straight to the local database, for moving clocks. */
const sql = (q: string) => expect(spawnSync("docker", ["exec", "-i", "supabase_db_seenzone", "psql", "-U", "postgres", "-Atq"], { input: q, encoding: "utf8", windowsHide: true }).stderr).toBe("");

test("a stranger finds a film, joins, marks it seen, and can undo it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Film, show or person" }).fill("local train");
  await page.keyboard.press("Enter");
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
  const cover = page.getByRole("button", { name: "Spoiler. Tap to see: episode 1" });
  await expect(cover).toBeVisible();
  await cover.click();
  await expect(cover).toHaveCount(0);
  await expect(page.locator(".spoiler[data-open=true] p")).toHaveCSS("filter", "none");
  await page.getByRole("button", { name: /[Ss]een.*: episode 2$/ }).click();
  await expect(page.getByText("1 of 3 seen")).toBeVisible();
  await page.getByRole("button", { name: "Mark everything out so far" }).click();
  await expect(page.getByText("2 of 3 seen")).toBeVisible();
  await expect(page.getByRole("button", { name: /[Ss]een.*: episode 3$/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Season 2" }).click();
  await expect(page.getByText("0 of 1 seen")).toBeVisible();
  await page.goto("/seen");
  await expect(page.locator(".stub:visible")).toHaveText("2 eps seen");
});

test("region filter shows films in cinemas there and turns off TV and year", async ({ page }) => {
  const filters = () => page.locator("summary:visible", { hasText: "Filters" }).click();
  await page.goto("/browse");
  await filters();
  await page.getByLabel("In cinemas in").selectOption("IN");
  await expect(page.getByLabel("Films or TV")).toBeDisabled();
  await expect(page.getByLabel("Year")).toBeDisabled();
  await page.getByLabel("Show first").selectOption("latest");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.getByRole("heading", { name: "Latest in cinemas in India" })).toBeVisible();
  await expect(page.locator(".card:visible")).toHaveCount(1);
  await filters();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByRole("heading", { name: "Hot films" })).toBeVisible();
  await filters();
  await expect(page.getByLabel("In cinemas in")).toHaveValue("");
  await page.getByLabel("Films or TV").selectOption("tv");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.getByRole("link", { name: /Harbour Nights/ })).toBeVisible();
});

test("signing out and back in, wrong codes, and taken usernames", async ({ page }) => {
  const { name, email } = await join(page);
  await page.locator(".who").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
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
  await page.getByLabel("Code").fill("00000000");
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
  await page.goto("/browse?genre=99");
  await expect(page.getByText("Nothing matches all of those filters")).toBeVisible();
  for (const path of ["/", "/movie/1", "/search?q=train", "/signin", "/about"]) {
    await page.goto(path);
    await expect(page.locator("footer")).toContainText("not endorsed or certified by TMDB");
  }
});

test("privacy and contact are linked from every page and when joining", async ({ page }) => {
  await page.goto("/");
  await page.locator("footer").getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy", exact: true })).toBeVisible();
  await page.locator("footer").getByRole("link", { name: "Contact" }).click();
  await expect(page.getByRole("heading", { name: "Contact", exact: true })).toBeVisible();
  await expect(page.locator("main a[href^='mailto:']:visible, main .notice:visible")).toHaveCount(1);
  await page.locator("footer").getByRole("link", { name: "Terms" }).click();
  await expect(page.getByRole("heading", { name: "Terms", exact: true })).toBeVisible();
  await expect(page.getByText("hasn't been named yet")).toBeVisible();
  await page.goto("/join");
  await expect(page.locator(".auth").getByRole("link", { name: "the terms" })).toHaveAttribute("href", "/terms");
  await page.getByRole("link", { name: "What we keep about you" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
});

test("fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ["/", "/movie/1", "/tv/50", "/person/9", "/search?q=train", "/join", "/browse", "/search", "/rooms", "/privacy", "/contact", "/terms", "/complaint"]) {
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
  await expect(page.getByRole("heading", { name: "Hot films this week" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "People are talking" })).toHaveCount(0);
  await at("/browse");
  await expect(page.locator(".card:visible")).toHaveCount(4);
  await expect(page.getByRole("link", { name: "Join" })).toHaveCount(0);
  await at("/movie/1");
  await expect(page.getByRole("heading", { name: "The Last Local Train" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Sign in/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Reviews" })).toHaveCount(0);
  await at("/tv/50");
  await expect(page.getByRole("button", { name: "Spoiler. Tap to see: episode 1" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Sign in/ })).toHaveCount(0);
  for (const path of ["/join", "/signin", "/seen", "/rooms", "/account"]) {
    await at(path);
    await expect(page).toHaveURL("http://localhost:3102/");
  }
});

test("pages: <<< << < current > >> >>>, keeping the filters", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/browse?language=te");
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

test("a title: trailer on the page, everyone in it, and where to watch by country", async ({ page }) => {
  await page.route(/youtube/, (r) => r.fulfill({ contentType: "text/html", body: "player" }));
  await page.goto("/movie/1");
  await expect(page.locator("iframe")).toHaveCount(0); // nothing from YouTube until it's asked for
  await page.getByRole("button", { name: "Trailer", exact: true }).click();
  await expect(page.locator("iframe:visible")).toHaveAttribute("src", /youtube-nocookie\.com\/embed\/official01/);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("iframe")).toHaveCount(0);

  await page.route("**/credits?*", (r) => r.abort(), { times: 1 });
  await page.getByText("Full cast 30").click();
  await page.getByRole("button", { name: "Try again" }).click(); // the lists are fetched when opened, so that can fail
  await expect(page.locator(".people:visible li")).toHaveCount(30);
  await page.getByText("Full cast 30").click();
  await page.getByText("Full crew 25").click();
  await expect(page.locator(".people:visible li")).toHaveCount(25);
  await expect(page.locator(".people:visible li", { hasText: "Sound Mixer, Foley" })).toHaveCount(1);

  await expect(page.getByRole("link", { name: "Netflix" })).toHaveAttribute("href", "https://www.netflix.com/title/1");
  await expect(page.getByRole("link", { name: "Apple TV Store" })).toHaveAttribute("href", /themoviedb\.org.*locale=IN/);
  await expect(page.getByRole("link", { name: "JustWatch" })).toBeVisible();
  await page.getByLabel("Your country").selectOption("US");
  await expect(page.getByText("No streaming, rental or purchase options")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "In cinemas in United States of America" })).toBeVisible();
  await page.goto("/tv/50");
  await expect(page.getByText("Full cast 30")).toBeVisible();
});

const database = () => { process.loadEnvFile(".env.local"); return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } }); };
const review = (page: Page, text: string) => page.locator(".review-list > li:visible", { hasText: text });

test("reviews: write, hide a spoiler, edit, vote, report, moderate", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const admin = database();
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
  await expect(page.locator(".notice:visible time")).toHaveText(/^\d{1,2} \w+ \d{4}, \d{1,2}:\d\d [ap]m$/i);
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
  await bob.goto("/mod?show=reviews");
  const item = bob.locator(".queue > li:visible", { hasText: word });
  await expect(item).toContainText("Held by the filter: Link");
  await expect(item).toContainText("Reported once");
  await passesRules(bob);
  await bob.goto("/mod");
  await passesRules(bob);
  await bob.goto("/mod?show=reviews");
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
  await page.getByRole("button", { name: /[Ss]een.*: episode 1$/ }).click();
  await page.getByLabel("Review Season 2").fill(`${word} better than the first`);
  await page.getByLabel("The whole review is a spoiler").check();
  await page.getByRole("button", { name: "Post review" }).click();
  await expect(page.getByRole("heading", { name: "Your review" })).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/tv/50?season=2&sort=new");
  await review(visitor, word).getByRole("button", { name: /Spoiler/ }).click();
  await expect(review(visitor, word)).toContainText("better than the first");
  await review(visitor, word).getByRole("link", { name: "Sign in to upvote" }).click();
  await expect(visitor).toHaveURL(/signin/);
  await visitor.goto("/tv/50?season=1&sort=new");
  await expect(visitor.getByRole("heading", { name: "Reviews of Season 1" })).toBeVisible();
  await expect(review(visitor, word)).toHaveCount(0);
});

test("star ratings: rate a film, see it on your review, lose it when you unmark", async ({ page }) => {
  const word = unique();
  await join(page, "/join?next=/movie/3");
  await expect(page.getByRole("group", { name: "Your rating of Quiet Orbit" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mark as seen" }).click();
  const stars = page.getByRole("group", { name: "Your rating of Quiet Orbit" });
  await stars.locator("label").nth(7).click();
  await expect(stars.getByText("Saved")).toBeVisible();
  await page.getByLabel("Review Quiet Orbit").fill(`${word} slow but worth it`);
  await page.getByRole("button", { name: "Post review" }).click();
  await page.getByRole("link", { name: "Newest" }).click();
  await expect(review(page, word)).toContainText("Rated it 8/10");
  await stars.getByRole("radio", { name: "8 out of 10" }).press("ArrowRight");
  await expect(stars).toContainText("9/10");
  await expect(stars.getByText("Saved")).toBeVisible();
  await page.reload();
  await expect(stars.getByRole("radio", { name: "9 out of 10" })).toBeChecked();
  await page.getByRole("button", { name: "✓ Seen" }).click();
  await expect(stars).toHaveCount(0);
  await expect(review(page, word)).not.toContainText("/10");
});

test("your account: rename, change email with two codes, download, delete", async ({ page }) => {
  test.setTimeout(60_000);
  const { name, email } = await join(page, "/join?next=/account");
  await page.getByLabel("New username").fill(`${name}x`);
  await page.getByRole("button", { name: "Change username" }).click();
  await expect(page.getByRole("heading", { name: `${name}x` })).toBeVisible();
  await expect(page.getByText("You can change it again on")).toBeVisible();

  await page.getByLabel("New email").fill("someone@mailinator.com");
  await page.getByRole("button", { name: "Send codes" }).click();
  await expect(page.getByText("Temporary email addresses don't work here")).toBeVisible();
  const next = `new-${email}`;
  await page.waitForTimeout(5500); // the auth server's gap between emails
  await page.getByLabel("New email").fill(next);
  await page.getByRole("button", { name: "Send codes" }).click();
  await expect(page.getByText("Check both inboxes")).toBeVisible();
  await page.reload();
  await page.getByLabel(`Code sent to ${next}`).fill(await codeFor(next, page));
  // One wrong code first: the right one is used up, and trying again still works
  await page.getByLabel("Code from your current inbox").fill("00000000");
  await page.getByRole("button", { name: "Confirm new email" }).click();
  await expect(page.getByText("One of those codes is wrong")).toBeVisible();
  await page.getByLabel("Code from your current inbox").fill(await codeFor(email, page, /change your Seenzone email/));
  await page.getByRole("button", { name: "Confirm new email" }).click();
  await expect(page.getByText(`You sign in with ${next}`)).toBeVisible();

  const file = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download my data" }).click();
  const data = JSON.parse(await readFile(await (await file).path(), "utf8"));
  expect(data.account).toMatchObject({ username: `${name}x`, email: next });

  await page.getByText("Delete my account").click();
  await page.getByLabel(/to confirm/).fill("nope");
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByText("That isn't your username")).toBeVisible();
  await page.getByLabel(/to confirm/).fill(`${name}x`);
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByRole("heading", { name: "Your account is deleted" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  await page.goto("/account/data");
  await expect(page.getByText("Sign in first.")).toBeVisible();
});

test("want to watch: from a poster, from the title page, and gone once seen", async ({ page }) => {
  await join(page, "/join?next=/browse");
  const mark = (name: string) => page.locator(".grid:visible, .shelf:visible").getByRole("button", { name: `Want to watch ${name}` }).first();
  await mark("Monsoon Heist").click();
  await expect(mark("Monsoon Heist")).toHaveAttribute("aria-pressed", "true");
  await page.goto("/movie/4"); // not out yet: you can still want it
  const want = page.locator(".title").getByRole("button", { name: "Want to watch Not Out Yet" });
  await want.click();
  await expect(want).toHaveAttribute("aria-pressed", "true");
  await page.goto("/seen");
  await page.getByRole("link", { name: "Want to watch" }).click();
  await expect(page.locator(".card:visible .name")).toHaveText(["Not Out Yet", "Monsoon Heist"]);
  await mark("Not Out Yet").click();
  await expect(page.locator(".card:visible .name")).toHaveText(["Monsoon Heist"]);
  await page.locator(".card:visible").click();
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByRole("button", { name: "Favourite Monsoon Heist" })).toBeVisible();
  await page.goto("/seen?show=want");
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
});

test("on a phone: the choices are one line with yours in view, and nothing sticks out", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await expect(page.getByText("write one honest review")).toBeVisible(); // what this place is, for somebody new
  await join(page, "/join?next=/seen");
  for (const [path, name] of [["/seen?show=for-you", "For you"], ["/following?show=stars", "Actors and directors"], ["/seen", "Seen"]]) {
    await page.goto(path);
    const chosen = page.getByRole("navigation", { name: "Show" }).getByRole("link", { name, exact: true });
    await expect(chosen).toHaveAttribute("aria-current", "page");
    await expect(chosen).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await passesRules(page);
  }
  await expect(page.getByRole("link", { name: "Bring in your history" })).toBeVisible(); // an empty list says what to do
});

test("My list: search it, sort it, and show only films or TV", async ({ page }) => {
  await join(page, "/join?next=/movie/3");
  for (const path of ["/movie/3", "/movie/1", "/movie/2"]) {
    await page.goto(path);
    await page.getByRole("button", { name: "Mark as seen" }).click();
    await expect(page.getByRole("button", { name: /^Favourite/ })).toBeVisible();
  }
  await page.goto("/seen");
  const names = page.locator(".card:visible .name"), found = page.getByRole("status").filter({ hasText: /film|match/ }), sort = page.getByLabel("Sort by"), search = page.getByRole("searchbox", { name: "Search this list" });
  await expect(names).toHaveCount(3);
  await expect(found).toHaveText("3 films and shows");
  await sort.focus();
  await sort.selectOption("Title");
  await expect(page).toHaveURL("/seen?sort=title");
  await expect(names).toHaveText(["The Last Local Train", "Monsoon Heist", "Quiet Orbit"]); // "The" doesn't count
  await expect(sort).toBeFocused();
  await search.fill("ORBIT quiet");
  await search.press("Enter");
  await expect(names).toHaveText(["Quiet Orbit"]);
  await expect(sort).toHaveValue("title");
  await expect(found).toHaveText("1 title matching “ORBIT quiet”");
  await passesRules(page);
  await page.goBack();
  await expect(names).toHaveCount(3);
  await expect(search).toHaveValue("");
  await page.getByRole("combobox", { name: "Show", exact: true }).selectOption("TV shows");
  await expect(found).toContainText("Nothing on this list matches");
  await page.getByRole("link", { name: "Clear" }).click();
  await expect(names).toHaveCount(3);
  await expect(sort).toHaveValue("title");
  await page.goto("/seen?sort=title&page=9"); // past the end
  await expect(names).toHaveCount(3);
});

test("profiles: reviews and favourites show, what you've seen only if you say so", async ({ page, browser }) => {
  const { name } = await join(page, "/join?next=/movie/3");
  const word = unique();
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await page.getByRole("button", { name: "Favourite Quiet Orbit" }).click();
  await expect(page.getByRole("button", { name: "Favourite Quiet Orbit" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Review Quiet Orbit").fill(`${word} floats along nicely`);
  await page.getByRole("button", { name: "Post review" }).click();
  await page.getByRole("link", { name: "Newest" }).click();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/movie/3?sort=new");
  await review(visitor, word).getByRole("link", { name }).click();
  await expect(visitor.getByRole("heading", { name })).toBeVisible();
  await expect(visitor.locator(".card:visible .name")).toHaveText(["Quiet Orbit"]);
  await expect(visitor.locator(".review-list:visible")).toContainText(word);
  await expect(visitor.getByText(/Films? seen/)).toHaveCount(0);
  await visitor.goto(`/user/${name}?show=seen`);
  await expect(visitor.getByRole("heading", { name: "Reviews" })).toBeVisible();

  await page.goto(`/user/${name}`);
  await expect(page.getByText("Only you can see these numbers")).toBeVisible();
  await page.getByRole("link", { name: "Edit profile" }).click();
  await page.locator(".swatches label").nth(3).click();
  await page.getByLabel("Show what I've seen").check();
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await expect(page.getByLabel("Show what I've seen")).toBeChecked();
  await expect(page.locator(".who")).toHaveCSS("background-color", "rgb(142, 59, 208)");
  await visitor.reload();
  await expect(visitor.getByText("Film seen", { exact: true })).toBeVisible();
  await visitor.getByRole("link", { name: "Seen", exact: true }).click();
  await expect(visitor.locator(".grid:visible .card .name")).toHaveText(["Quiet Orbit"]);
  await visitor.goto("/user/nobody_here_1");
  await expect(visitor.getByRole("heading", { name: "We can't find that one" })).toBeVisible();
});

test("search suggests as you type, by mouse or keyboard, and finds people", async ({ page }) => {
  await page.goto("/about");
  const box = page.getByRole("combobox", { name: "Film, show or person" });
  const options = page.getByRole("listbox", { name: "Suggestions" }).getByRole("option");
  await box.pressSequentially("train", { delay: 40 });
  await expect(options).toHaveCount(2); // the adult one is left out
  await expect(page.getByRole("option", { name: /Train Person/ })).toContainText("The Last Local Train");
  await box.press("ArrowDown");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await box.press("Escape");
  await expect(options).toHaveCount(0);
  await box.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=train$/);
  await expect(page.locator(".found-people:visible li")).toHaveCount(1);
  await expect(page.locator(".card:visible")).toHaveCount(1);

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/search");
  await page.getByRole("combobox").fill("harbour");
  await page.getByRole("option", { name: /Harbour Nights/ }).click();
  await expect(page).toHaveURL(/\/tv\/50$/);
  await page.setViewportSize({ width: 1280, height: 740 });
  await box.fill("train person");
  await expect(options).toHaveCount(1);
  await box.press("ArrowDown");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/person\/9$/);
});

test("a person's page: their work by kind, with what you've seen ticked", async ({ page }) => {
  await join(page, "/join?next=/movie/1");
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByRole("button", { name: "✓ Seen" })).toBeVisible();
  await page.locator(".leads").getByRole("link", { name: /Asha Rao/ }).click();
  await expect(page.getByRole("heading", { name: "We can't find that one" })).toBeVisible(); // the pretend TMDB only knows one person
  await page.goto("/person/9");
  await expect(page.getByRole("heading", { name: "Train Person" })).toBeVisible();
  await expect(page.getByText("You've seen 1 of 4")).toBeVisible();
  await expect(page.getByText("Born 15 June 1980")).toBeVisible();
  const works = page.locator("#works");
  await expect(works.locator(".card")).toHaveCount(3);
  await expect(works.locator(".card", { hasText: "The Last Local Train" })).toContainText("Driver");
  await expect(works.locator(".card", { hasText: "The Last Local Train" }).locator(".stub")).toHaveText("Seen");
  await page.getByText("Read more").click();
  await expect(page.getByText("Second part.")).toBeVisible();
  await works.getByRole("link", { name: "As themselves 1" }).click();
  await expect(works.locator(".card .name")).toHaveText(["Quiet Orbit"]);
});

test("throwaway emails are turned away", async ({ page }) => {
  await page.goto("/join");
  await page.getByLabel("Email").fill("someone@mailinator.com");
  await page.getByLabel("Username").fill(unique());
  await page.getByLabel("I'm 18 or older").check();
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText("Temporary email addresses don't work here")).toBeVisible();
});

test("a room: ask, open, spoiler gate, live chat, a crowd, block, mute, close", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const admin = database();
  const film = 500_000_000 + Math.floor(Math.random() * 400_000_000);
  const said = (p: Page, text: string) => p.locator(".msg:visible", { hasText: text });
  const say = async (p: Page, text: string) => { await p.getByLabel("Your message", { exact: true }).fill(text); await p.keyboard.press("Enter"); await expect(said(p, text)).toBeVisible(); };

  // Ann has seen it and asks. Nine more asks open the room, and she's told.
  await page.goto(`/movie/${film}`);
  await expect(page.getByRole("link", { name: "Sign in to ask" })).toBeVisible();
  const { name: ann } = await join(page, `/join?next=/movie/${film}`);
  await expect(page.getByText("Mark the film as seen to ask.")).toBeVisible();
  // The picture and the buttons stay where they are, however much gets written under them.
  const still = () => page.evaluate(() => [".backdrop", ".title .poster", ".title .actions"].map((q) => { const b = document.querySelector(q)!.getBoundingClientRect(); return [b.x, b.y + scrollY, b.width, b.height].map(Math.round); }));
  const before = await still();
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.locator(".toast")).toContainText("The room opens when 10 more people ask."); // a message over the page
  expect(await still()).toEqual(before);
  await page.locator(".toast").getByRole("button", { name: "Ask for the room" }).click();
  await expect(page.locator(".toast")).toContainText("9 more people and it opens");
  await page.getByRole("button", { name: "Close this message" }).click();
  await expect(page.locator(".toast")).toHaveCount(0);
  await expect(page.getByText("1 of 10 asked")).toBeVisible();
  const spot = { p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null };
  const crowd = await Promise.all(Array.from({ length: 50 }, async (_, i) => {
    const username = `c${i}_${unique()}`.slice(0, 20);
    const { data } = await admin.auth.admin.createUser({ email: `${username}@example.com`, email_confirm: true, user_metadata: { username, adult_confirmed: true } });
    const id = data.user!.id;
    await admin.rpc("mark_seen", { p_user: id, p_type: "movie", p_tmdb_id: film, p_name: `Night Bus ${film}`, p_poster: null, p_year: 2026, p_season: null, p_episodes: null });
    return id;
  }));
  await Promise.all(crowd.slice(0, 9).map((id) => admin.rpc("ask_for_room", { p_user: id, ...spot })));
  await page.goto("/");
  await expect(page.locator(".top .badge")).toContainText("1");
  await page.getByRole("link", { name: /^Rooms/ }).click();
  await page.locator(".plain-list:visible").getByRole("link", { name: `Night Bus ${film}` }).click();
  await expect(page.getByText("Nobody has said anything yet")).toBeVisible();
  await expect(page.locator(".top .badge")).toHaveCount(0);
  const room = page.url();

  // Bob hasn't seen it: warned first
  const bob = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  await bob.goto(room);
  await bob.getByRole("link", { name: "Join Seenzone" }).click();
  await expect(bob).toHaveURL(/join/);
  const { name: bobName } = await join(bob, bob.url());
  await expect(bob.getByRole("heading", { name: "Spoilers ahead" })).toBeVisible();
  await bob.getByRole("button", { name: "Spoil it, let me in" }).click();
  await expect(bob.getByLabel("Your message", { exact: true })).toBeVisible();

  // They talk, live, both ways
  await expect(async () => { await say(page, `hello ${unique()}`); await expect(bob.locator(".msg:visible")).not.toHaveCount(0, { timeout: 1000 }); }).toPass({ timeout: 15_000 });
  await say(bob, "the bus was empty all along");
  await expect(said(page, "the bus was empty all along")).toBeVisible({ timeout: 3000 });

  // Ann sees that somebody is typing, but not who. Bob doesn't see his own.
  await bob.waitForTimeout(3200); // it's told at most every 3 seconds, and he has just sent something
  await bob.getByLabel("Your message", { exact: true }).pressSequentially("hm", { delay: 50 });
  await expect(page.getByText("Someone is typing")).toBeVisible();
  await expect(bob.getByText("Someone is typing")).toHaveCount(0);
  await bob.getByLabel("Your message", { exact: true }).fill("");
  await expect(page.getByText("Someone is typing")).toHaveCount(0, { timeout: 10_000 });

  // Bob fixes what he said, thinks better of a second message, and Ann sees both changes
  await bob.getByRole("button", { name: "Options for your message" }).last().click();
  await bob.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(bob.getByText("Editing your message")).toBeVisible();
  await passesRules(bob);
  await bob.getByLabel("Your message", { exact: true }).fill("the bus was empty the whole time");
  await bob.getByRole("button", { name: "Save" }).click();
  await expect(said(page, "the bus was empty the whole time")).toContainText("edited");
  await expect(said(page, "all along")).toHaveCount(0);
  await expect(bob.getByLabel("Your message", { exact: true })).toHaveValue("");
  await bob.waitForTimeout(2100);
  await say(bob, "never mind this one");
  await expect(said(page, "never mind this one")).toBeVisible();
  await bob.keyboard.press("ArrowUp"); // edits the last one, as in other chats
  await expect(bob.getByLabel("Your message", { exact: true })).toHaveValue("never mind this one");
  await bob.keyboard.press("Escape");
  bob.once("dialog", (d) => d.accept());
  await bob.getByRole("button", { name: "Options for your message" }).last().click();
  await bob.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(said(page, "never mind this one")).toHaveCount(0);
  await expect(said(bob, "never mind this one")).toHaveCount(0);

  // Bob blurs part of a message, and Ann has to tap to read it
  const typed = bob.getByLabel("Your message", { exact: true });
  await typed.fill("wait until the driver turns round");
  await bob.getByRole("button", { name: "Hide selected words" }).click();
  await expect(bob.getByText("Select the words you want to hide first")).toBeVisible();
  await typed.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(11, 33));
  await bob.getByRole("button", { name: "Hide selected words" }).click();
  await expect(typed).toHaveValue("wait until >!the driver turns round!<");
  await typed.press("Enter");
  await expect(said(page, "wait until")).not.toContainText(">!", { timeout: 3000 });
  await passesRules(page);
  await said(page, "wait until").getByRole("button", { name: "Show spoiler" }).click();
  await expect(said(page, "wait until").locator('.hidden-bit[data-open="true"]')).toHaveText("the driver turns round");
  await page.getByRole("button", { name: `Options for ${bobName}'s message` }).last().click();
  await page.getByRole("button", { name: "Reply" }).click();
  await expect(page.locator(".answering")).toContainText("wait until [spoiler]");
  await page.getByRole("button", { name: "Cancel reply" }).click();
  bob.once("dialog", (d) => d.accept());
  await bob.getByRole("button", { name: "Options for your message" }).last().click();
  await bob.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(said(page, "wait until")).toHaveCount(0);

  // Ann reacts and replies; both of them see it, and the count of people
  await expect(page.getByText("2 people here now")).toBeVisible();
  await page.getByRole("button", { name: `Options for ${bobName}'s message` }).click();
  await page.getByRole("button", { name: "Funny" }).click();
  await expect(said(bob, "the bus was empty").getByRole("button", { name: "Funny, 1" })).toHaveAttribute("aria-pressed", "false");
  await said(bob, "the bus was empty").getByRole("button", { name: "Funny, 1" }).click();
  await expect(said(page, "the bus was empty").getByRole("button", { name: "Funny, 2" })).toHaveAttribute("aria-pressed", "true");
  await said(page, "the bus was empty").getByRole("button", { name: "Funny, 2" }).click();
  await expect(said(bob, "the bus was empty").getByRole("button", { name: "Funny, 1" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: `Options for ${bobName}'s message` }).click();
  await page.getByRole("button", { name: "Reply" }).click();
  await expect(page.getByText(`Replying to ${bobName}`)).toBeVisible();
  await say(page, "I knew it");

  // Typing @ offers the people who have talked here. Bob is rung, and the name is a link.
  const box = page.getByLabel("Your message", { exact: true });
  await box.fill("over to @");
  await expect(page.getByRole("option", { name: `@${bobName}` })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue(`over to @${bobName} `);
  await page.keyboard.type("now");
  await page.keyboard.press("Enter");
  await expect(said(page, "over to").getByRole("link", { name: `@${bobName}` })).toHaveAttribute("href", `/user/${bobName}`);
  await expect(said(bob, "over to").locator('.mention[data-me="true"]')).toBeVisible();
  await expect(page.getByText(`Replying to ${bobName}`)).toHaveCount(0);
  await expect(said(bob, "I knew it").getByRole("button", { name: new RegExp(`In reply to ${bobName}\\s*:\\s*the bus was empty the whole time`) })).toBeVisible();
  await page.getByRole("button", { name: `Options for ${bobName}'s message` }).click();
  await passesRules(page);
  await passesRules(bob);
  await page.getByRole("button", { name: `Options for ${bobName}'s message` }).click();
  await bob.getByLabel("Your message", { exact: true }).fill("see www.example.com/x");
  await bob.keyboard.press("Enter");
  await expect(bob.getByText("New accounts can't post links")).toBeVisible();
  await expect(bob.getByLabel("Your message", { exact: true })).toHaveValue("see www.example.com/x");
  await bob.getByLabel("Your message", { exact: true }).fill("");

  // Bob's phone rings for a reply while he's elsewhere. Reading the page clears it.
  await bob.goto("/movie/1");
  await expect(bob.locator(".bell .badge")).toHaveCount(0);
  const mine = said(page, "the bus was empty");
  await page.getByRole("button", { name: `Options for ${bobName}'s message` }).click();
  await mine.getByRole("button", { name: "Reply" }).or(page.locator(".msg-menu").getByRole("button", { name: "Reply" })).first().click();
  await say(page, "called it early");
  await expect(async () => { await bob.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await expect(bob.locator(".bell .badge")).toHaveText("1", { timeout: 1000 }); }).toPass({ timeout: 10_000 });
  await bob.locator(".bell").click();
  await expect(bob.locator(".notes li:visible").first()).toContainText(`${ann} replied to you in Night Bus ${film}`);
  await expect(bob.locator(".notes li:visible").first()).toContainText("called it early");
  await expect(bob.locator(".bell .badge")).toHaveCount(0);
  await passesRules(bob);
  await bob.locator(".notes a:visible").first().click();
  await expect(bob.getByLabel("Your message", { exact: true })).toBeVisible();

  // Fifty people at once, and both browsers show all of it in the same order
  const id = Number(room.split("/").pop());
  const sent = await Promise.all(crowd.map((user, i) => admin.rpc("post_message", { p_user: user, p_room: id, p_body: `crowd ${i} here`, p_hold_reason: null }).single()));
  expect(sent.filter((r) => r.error)).toEqual([]);
  await Promise.all([page, bob].map((p) => expect(said(p, "crowd")).toHaveCount(50, { timeout: 5000 })));
  const words = (p: Page) => said(p, "crowd").evaluateAll((all) => all.map((e) => /crowd \d+/.exec(e.textContent!)![0]));
  expect(await words(page)).toEqual(await words(bob));
  await expect(bob.locator(".msg:visible").last()).toBeInViewport();
  expect(await bob.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight])).toEqual([true, true]);

  // Scrolled up, new ones wait behind a button
  await bob.locator(".log").evaluate((el) => { el.scrollTop = 0; });
  await say(page, "are you");
  await say(page, "still here"); // straight after: the box waits out the short gap itself
  await bob.getByRole("button", { name: "2 new messages" }).click();
  await expect(said(bob, "still here")).toBeInViewport();

  // Ann blocks Bob, undoes it, then becomes a moderator and mutes him
  const options = page.getByRole("button", { name: `Options for ${bobName}'s message` });
  await options.click();
  await page.getByRole("button", { name: `Block ${bobName}` }).click();
  await expect(options).toHaveCount(0);
  await expect(said(page, "I knew it")).toContainText("A message that isn't here any more");
  await page.getByRole("link", { name: /^Rooms/ }).click();
  await expect(page.locator("footer")).toBeVisible(); // hidden inside a room, back outside
  await page.getByRole("button", { name: `Unblock ${bobName}` }).click();
  await expect(page.getByRole("button", { name: `Unblock ${bobName}` })).toHaveCount(0);
  await admin.from("profiles").update({ role: "superadmin" }).eq("username", ann);
  await page.goto(room);
  await page.getByRole("button", { name: "Earlier messages" }).click();
  await options.click();
  await page.getByRole("button", { name: "Mute 1 hour" }).click();
  await expect(page.getByText(`${bobName} is muted for an hour.`)).toBeVisible();
  await bob.getByLabel("Your message", { exact: true }).fill("can I talk?");
  await bob.keyboard.press("Enter");
  await expect(bob.getByText("A moderator has muted you").first()).toBeVisible();
  await options.click();
  await page.getByRole("button", { name: "Remove message" }).click();
  await expect(bob.locator(".msg:visible .bubble > p", { hasText: "the bus was empty" })).toHaveCount(0);
  // He came back in after it was said, so it may be one page up. The button's name depends on whether the crowd arrived all at once.
  const up = bob.getByRole("button", { name: /^(Earlier messages|Go to where you left off)$/ });
  await expect(said(bob, "I knew it").or(up).first()).toBeVisible();
  if (await up.isVisible()) await up.click();
  await expect(said(bob, "I knew it")).toContainText("A message that isn't here any more");

  // Closing sends everyone out
  page.on("dialog", (d) => d.accept());
  await page.getByText("Room controls").click();
  await page.getByRole("button", { name: "Lock", exact: true }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This room is closed" })).toBeVisible();
  await expect(bob.getByRole("heading", { name: "This room is closed" })).toBeVisible();

  // A superadmin opens another with one click, and one for an episode nobody asked about
  await page.goto(`/movie/${film + 1}`);
  await page.getByRole("button", { name: "Open it now" }).click();
  await expect(page).toHaveURL(/\/room\/\d+$/);
  await page.goto("/tv/50?season=2");
  const open = page.getByRole("button", { name: "Open the room for episode 1 now" });
  const enter = page.getByRole("link", { name: "Enter the room for episode 1" });
  await expect(open.or(enter)).toBeVisible();
  if (await open.isVisible()) await open.click(); else await enter.click();
  await expect(page.getByText("Harbour Nights, season 2 episode 1").first()).toBeVisible();
});

test("strike, ban, appeal, undone", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const admin = database();
  const { name: kay } = await join(page, "/join?next=/movie/2");
  const boss = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  const { name: bossName } = await join(boss);
  await admin.from("profiles").update({ role: "superadmin" }).eq("username", bossName);

  await boss.goto("/mod");
  await expect(boss.getByRole("heading", { name: "Waiting for you" })).toBeVisible();
  await boss.getByRole("link", { name: "People", exact: true }).click();
  await boss.getByLabel("Username").fill(kay);
  await boss.getByRole("button", { name: "Search" }).click();
  await boss.getByRole("link", { name: kay }).click();
  const strike = async (told: string) => {
    await boss.getByLabel("Which rule?").selectOption("abuse");
    await boss.getByLabel("What happened?").fill("Called someone names");
    await boss.getByRole("button", { name: "Give strike" }).click();
    await expect(boss.getByText(told)).toBeVisible();
  };
  await strike("Strike 1 given. It's a warning.");
  await strike("Strike 2 given. They're banned for 1 day.");
  expect(await boss.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page.reload();
  await expect(page.getByText("You're banned until")).toBeVisible();
  await expect(page.locator(".bell .badge")).toHaveText("2");
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByText("Your account is suspended")).toBeVisible();
  await page.getByRole("link", { name: "See why, or appeal" }).click();
  const second = page.locator(".queue > li:visible", { hasText: "Strike 2" });
  await second.getByText("Appeal this").click();
  await second.getByLabel("Why was this wrong?").fill("It was a line from the film");
  await second.getByRole("button", { name: "Send appeal" }).click();
  await expect(second.getByText("Your appeal is waiting for a moderator.")).toBeVisible();
  await expect(page.locator(".bell .badge")).toHaveCount(0);

  await boss.goto("/mod?show=appeals");
  const item = boss.locator(".queue > li:visible", { hasText: kay });
  await item.getByLabel(/^Reply to/).fill("Fair enough");
  await item.getByRole("button", { name: "Accept and undo it" }).click();
  await expect(item).toHaveCount(0);
  await boss.getByRole("link", { name: "Log", exact: true }).click();
  await expect(boss.getByText(`accepted ${kay}'s appeal`)).toBeVisible();
  await page.reload();
  await expect(page.getByText("You're banned until")).toHaveCount(0);
  await expect(second).toContainText("Appeal accepted. This has been undone.");
  await expect(second).toContainText("Fair enough");
  await page.getByRole("link", { name: "Read the rules" }).click();
  await expect(page.getByRole("heading", { name: "The rules" })).toBeVisible();
});

// These flip settings the whole site shares, so they run by themselves at the end.
test("invite only and big releases @last", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const admin = database();
  const { name } = await join(page);
  await admin.from("profiles").update({ role: "superadmin" }).eq("username", name);
  const group = unique();
  await page.goto("/mod?show=invites");
  await page.getByRole("button", { name: "Make it invite only" }).click();
  try {
    await expect(page.getByText("Only people with an invite can join.")).toBeVisible();
    await page.getByLabel("Who's it for?").fill(group);
    await page.getByRole("button", { name: "Make invite" }).click();
    const newest = page.locator(".plain-list:visible > li", { hasText: group });
    await expect(newest).toContainText("0 of 1 used, until");
    const { data } = await admin.from("invites").select("code").eq("note", group).single();

    const friend = await (await browser.newContext()).newPage();
    await friend.goto("/join");
    await friend.getByLabel("Email").fill(`${unique()}@example.com`);
    await friend.getByLabel("Username").fill(unique());
    await friend.getByLabel("Invite code").fill("NOPE");
    await friend.getByLabel("I'm 18 or older").check();
    await friend.getByRole("button", { name: "Email me a code" }).click();
    await expect(friend.getByText("Seenzone is invite only for now. Check")).toBeVisible();
    await join(friend, `/join?invite=${data!.code}`);
    await page.reload();
    await expect(newest).toContainText("1 of 1 used, no longer works");
  } finally {
    await admin.from("moderation_settings").update({ invite_only: false }).eq("only_row", true);
  }
  await page.goto("/movie/2");
  const on = page.getByRole("button", { name: "Feature on the home page" }), off = page.getByRole("button", { name: "Take off the home page" });
  await expect(on.or(off)).toBeVisible();
  if (await off.isVisible()) await off.click(); // left behind by a run that failed
  await on.click();
  await expect(page.getByRole("button", { name: "Take off the home page" })).toBeVisible();
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/");
  await expect(visitor.locator(".big-one:visible")).toContainText("Monsoon Heist");
  await page.getByRole("button", { name: "Take off the home page" }).click();
  await expect(page.getByRole("button", { name: "Feature on the home page" })).toBeVisible();
});

test("rows move with a button on the edge tile, and a tile's ring isn't cut off", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await page.goto("/");
  const box = page.locator(".shelf-box:not(.room-cards):visible").first();
  const row = box.locator(".shelf");
  // Fill the row out, so there's always something to scroll to
  await row.evaluate((ul) => { while (ul.children.length < 12) ul.append(ul.children[0].cloneNode(true)); ul.style.paddingRight = "13px"; });
  const more = box.getByRole("button", { name: "Scroll to more" }), back = box.getByRole("button", { name: "Scroll back" });
  await expect(back).toHaveCount(0);
  await more.click();
  await expect(back).toBeVisible();
  await expect.poll(() => row.evaluate((ul) => ul.scrollLeft)).toBeGreaterThan(100); // it slides
  for (let i = 0; i < 12 && await more.count(); i++) { await more.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(450); }
  await expect(more).toHaveCount(0);
  await expect(back).toBeFocused();
  await row.evaluate((ul) => { ul.scrollLeft = 0; });
  await expect(back).toHaveCount(0);
  // Lifted 4 and ringed by 5, on all sides
  await row.locator(".card").first().hover();
  await page.waitForTimeout(250);
  const room = await row.evaluate((ul) => {
    const a = ul.getBoundingClientRect(), b = ul.querySelector(".poster")!.getBoundingClientRect();
    return Math.min(b.left - a.left, b.top - a.top);
  });
  expect(room).toBeGreaterThanOrEqual(5);
});

test("up next: the following episode, one press to move on, then its date", async ({ page }) => {
  await join(page, "/join?next=/tv/50");
  await page.goto("/seen?show=next");
  await expect(page.getByText("You're all caught up")).toBeVisible();
  await page.goto("/tv/50?season=1");
  await page.getByRole("button", { name: "Seen it: episode 1" }).click();
  await expect(page.getByRole("button", { name: "✓ Seen: episode 1" })).toBeVisible();
  await page.goto("/");
  const row = page.getByRole("list", { name: "Up next" });
  await expect(row).toContainText("Season 1, episode 2");
  await expect(row).toContainText("Part 2");
  await page.locator("section", { has: page.getByRole("heading", { name: "Up next" }) }).getByRole("link", { name: "See all" }).click();
  await page.getByRole("button", { name: "Stop watching Harbour Nights" }).click();
  await expect(page.getByRole("heading", { name: "Shows you stopped" })).toBeVisible();
  await page.getByRole("button", { name: "Bring back Harbour Nights" }).click();
  await page.getByRole("button", { name: "Seen it: Harbour Nights, season 1, episode 2" }).click();
  await expect(page.locator(".coming:visible li")).toContainText(["Season 1, episode 3"]);
  await expect(page.locator(".coming:visible")).toContainText("1 Jan 2099");
  await page.goto("/movie/4"); // not out until 2099
  // The button changes at once, so wait for the save itself before leaving the page.
  const saved = page.waitForResponse((r) => r.request().method() === "POST");
  await page.locator(".title").getByRole("button", { name: "Want to watch Not Out Yet" }).click();
  await (await saved).finished();
  await page.goto("/seen?show=next");
  await expect(page.locator(".coming:visible li")).toHaveCount(2);
  await passesRules(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await passesRules(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("import a history, check it first, then get suggestions from it", async ({ page }) => {
  await join(page, "/join?next=/import");
  await page.goto("/import");
  await expect(page.getByRole("heading", { name: "Bring in your history" })).toBeVisible();
  const choose = page.getByLabel("Choose your file");
  await choose.setInputFiles({ name: "x.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2") });
  await expect(page.locator(".drop .error")).toContainText("isn't a Letterboxd or IMDb export");
  await choose.setInputFiles([
    { name: "watched.csv", mimeType: "text/csv", buffer: Buffer.from("Date,Name,Year,Letterboxd URI\n2024-05-05,Monsoon,2026,x\n2024-05-05,Quiet Orbit,2026,x\n2024-05-05,Not Out Yet,2099,x\n2024-05-05,Lost Reel,1931,x") },
    { name: "ratings.csv", mimeType: "text/csv", buffer: Buffer.from("Const,Your Rating,Date Rated,Title,Title Type,Year\ntt0000002,9,2024-02-03,Monsoon Heist,Movie,2026\ntt0000050,8,2024-02-03,Part 2,TV Episode,2024\ntt0000051,8,2024-02-03,Harbour Nights,TV Series,2024") },
  ]);
  await expect(page.getByRole("heading", { name: /^Check your/ })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Are these right? 1" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Found", exact: true }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("Season 1, episode 2")).toBeVisible();
  for (const title of ["We couldn't find these: 1", "Not out yet: 1", "Shows you rated: 1"]) await expect(page.getByText(title)).toBeVisible();
  await passesRules(page);
  await page.getByRole("button", { name: "Add 3 titles" }).click();
  await expect(page.getByText("Added 3 titles to your seen list, 1 rating, and 0 titles to your want list.")).toBeVisible();
  await page.getByRole("link", { name: "See your list" }).click();
  await expect(page.locator(".grid li")).toHaveCount(3);

  // Rated 9, so its similar titles are suggested, minus the ones already seen
  await page.goto("/");
  const row = page.locator("section", { has: page.getByRole("heading", { name: "Because you liked Monsoon Heist" }) });
  await expect(row.getByRole("link", { name: /The Last Local Train/ })).toBeVisible();
  await expect(row.getByRole("link", { name: /Quiet Orbit/ })).toHaveCount(0);
  await row.getByRole("link", { name: "More for you" }).click();
  await expect(page.getByText("Because of Monsoon Heist")).toBeVisible();
  await passesRules(page);
  await page.getByRole("button", { name: "Want to watch The Last Local Train" }).click();
  await page.reload();
  await expect(page.getByText("No suggestions right now")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Because you liked/ })).toHaveCount(0);
});

test("make a list, share it, follow its maker, report it, and a moderator decides", async ({ page, browser }) => {
  const maker = await join(page, "/join?next=/movie/1");
  await page.goto("/movie/1");
  await page.getByRole("button", { name: "Add to a list" }).click();
  await page.getByLabel("New list").fill("Trains at night");
  await page.getByRole("button", { name: "Make it and add The Last Local Train" }).click();
  await expect(page.getByRole("checkbox", { name: "Trains at night" })).toBeChecked();
  await passesRules(page);
  await page.getByRole("button", { name: "Close" }).click();
  await page.goto("/seen?show=lists");
  await expect(page.getByText("1 title, only you")).toBeVisible();
  await passesRules(page);
  await page.getByRole("link", { name: /Trains at night/ }).click();
  await page.getByRole("link", { name: "Edit list" }).click();
  await page.getByLabel("Add a film or show").fill("monsoon");
  await page.getByRole("button", { name: "Add Monsoon Heist" }).click();
  const rows = page.getByRole("list", { name: "On this list" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Move Monsoon Heist up" }).click();
  await expect(rows.first()).toContainText("Monsoon Heist");
  await passesRules(page);
  await page.getByLabel(/Public/).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Public", { exact: true })).toBeVisible();
  const at = new URL(page.url()).pathname;

  const other = await (await browser.newContext()).newPage();
  const fan = await join(other, `/join?next=/user/${maker.name}`);
  await other.goto(`/user/${maker.name}`);
  const saved = other.waitForResponse((r) => r.request().method() === "POST");
  await other.getByRole("button", { name: `Follow ${maker.name}`, exact: true }).click();
  await (await saved).finished();
  await expect(other.getByRole("button", { name: `Following ${maker.name}` })).toBeVisible();
  await other.getByRole("link", { name: "Lists 1" }).click();
  await expect(other.getByRole("link", { name: /Trains at night/ })).toBeVisible();
  await passesRules(other);
  await other.goto("/following");
  await expect(other.locator(".feed")).toContainText("shared a list of 2");
  await passesRules(other);
  await other.getByRole("heading", { name: "Trains at night" }).getByRole("link").click();
  await expect(other.getByText("You've seen 0")).toBeVisible();
  await other.getByRole("button", { name: `Report ${maker.name}'s list` }).click();
  await other.getByLabel("Something else").check();
  await other.getByRole("button", { name: "Send report" }).click();
  await expect(other.getByText("A moderator will look at it")).toBeVisible();
  await passesRules(other);

  await page.goto("/notifications");
  await expect(page.getByText(`${fan.name} started following you`)).toBeVisible();
  await page.goto("/following?show=followers");
  await expect(page.getByRole("link", { name: fan.name })).toBeVisible();
  await passesRules(page);

  // The fan becomes a moderator and takes it down
  const db = database();
  await db.from("profiles").update({ role: "moderator" }).eq("username", fan.name);
  await other.goto("/mod?show=lists");
  const item = other.locator(".queue > li", { has: other.getByRole("link", { name: maker.name }) });
  await expect(item).toContainText("On it: Monsoon Heist, The Last Local Train");
  await passesRules(other);
  await item.getByRole("button", { name: "Remove" }).click();
  await expect(item).toHaveCount(0);
  await page.goto(at);
  await expect(page.getByText("A moderator removed this list.")).toBeVisible();
  await page.getByRole("link", { name: "See why, or appeal" }).click();
  await expect(page.getByRole("heading", { name: "List removed: Trains at night" })).toBeVisible();

  // Blocking from a profile
  await page.goto(`/user/${fan.name}`);
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: `Block ${fan.name}` }).click();
  await expect(page.getByText("You've blocked them.")).toBeVisible();
  await page.goto("/following?show=followers");
  await expect(page.getByText("Nobody follows you yet.")).toBeVisible();
});

test("your year: hours, months and a picture to save", async ({ page }) => {
  const me = await join(page, "/join?next=/year");
  await page.goto("/year");
  await expect(page.getByText("it all adds up here")).toBeVisible();
  const db = database();
  const { data: user } = await db.from("profiles").select("id").eq("username", me.name).single();
  const day = `${new Date().getUTCFullYear()}-01-02`, film = (id: number, name: string, rating: number) => ({ type: "movie", id, name, poster: null, year: 2026, want: false, seen_on: day, rating, season: null, episode: null });
  await db.rpc("import_titles", { p_user: user!.id, p_items: [film(1, "The Last Local Train", 9), film(2, "Monsoon Heist", 6), { ...film(50, "Harbour Nights", 0), type: "tv", rating: null, season: 1, episode: 1 }] });
  await page.goto("/seen");
  await page.getByRole("link", { name: "Your stats" }).click();
  // Everything first, then the year
  await expect(page.getByRole("heading", { name: "All time" })).toBeVisible();
  await expect(page.getByText("5 hours")).toBeVisible();
  await expect(page.getByRole("listitem", { name: "9 out of 10: 1 time" })).toBeVisible();
  const directors = page.locator("section div", { has: page.getByRole("heading", { name: "Most-watched directors" }) });
  await expect(directors.getByRole("link", { name: /V\. Kumar/ })).toHaveAttribute("href", "/person/100");
  await expect(directors).toContainText("2 films, your average 7.5");
  await expect(page.getByRole("link", { name: "India" })).toHaveAttribute("href", "/browse?country=IN");
  await passesRules(page);
  await page.getByRole("link", { name: day.slice(0, 4) }).click();
  await expect(page.getByRole("heading", { name: /so far$/ })).toBeVisible();
  await expect(page.getByText("5 hours")).toBeVisible(); // 128 + 128 + 48 minutes
  await expect(page.getByRole("listitem", { name: "January: 2 films" })).toBeVisible();
  await expect(page.getByText("You gave it 9").filter({ visible: true })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Save picture" }).click()]);
  expect(file.suggestedFilename()).toBe(`seenzone-${day.slice(0, 4)}.png`);
  expect((await readFile(await file.path())).readUInt32BE(16)).toBe(1080);
  await passesRules(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await passesRules(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("diary: change the day, watch it again, and see both on the calendar", async ({ page }) => {
  await join(page, "/join?next=/movie/1");
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByText(/^Watched \d+ \w+ \d{4}$/)).toBeVisible();
  const year = new Date().getUTCFullYear() - 1;
  await page.getByRole("button", { name: "Change date" }).click();
  await expect(page.getByLabel("When did you watch it?")).toBeFocused();
  await page.getByLabel("When did you watch it?").fill(`${year}-03-05`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(`Watched 5 Mar ${year}`)).toBeVisible();
  await page.getByRole("button", { name: "Watched it again" }).click();
  await page.getByLabel("When did you watch it again?").fill(`${year}-03-20`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(`Again 20 Mar ${year}`)).toBeVisible();
  await passesRules(page);

  await page.goto("/tv/50");
  await page.getByRole("button", { name: "Mark everything out so far" }).click();
  await page.getByRole("button", { name: "Change dates" }).click();
  await page.getByLabel(/^One date for all 2 episodes/).fill(`${year}-03-05`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(`Watched 5 Mar ${year}`)).toBeVisible();

  await page.goto("/seen");
  await page.getByRole("link", { name: "Diary" }).click();
  await expect(page.getByText("Nothing this month.")).toBeVisible();
  await page.goto(`/seen?show=diary&m=${year}-03`);
  await expect(page.locator("a.square")).toHaveCount(2);
  await expect(page.getByText("Season 1, episodes 1–2")).toBeVisible();
  await expect(page.getByText("Watched again")).toHaveCount(1);
  await passesRules(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await passesRules(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("link", { name: "The Last Local Train", exact: true }).first().click();
  await page.getByRole("button", { name: `Remove 20 Mar ${year}` }).click();
  await expect(page.getByText("Again 20 Mar")).toHaveCount(0);
  await page.getByRole("button", { name: "Change date" }).click();
  await page.getByRole("button", { name: "I don't remember" }).click();
  await expect(page.getByText("You don't remember when you watched this")).toBeVisible();
});

test("tonight: a few questions, then picks, starting with the want list", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /What should I watch tonight/ }).click();
  await passesRules(page);
  await page.getByText("Edge of my seat").click();
  await page.getByText("Netflix").click();
  await page.getByRole("button", { name: "Find me something" }).click();
  await expect(page.getByRole("heading", { name: "Tonight, how about…" })).toBeVisible();
  await expect(page.locator(".tonight-pick .why")).toHaveText("Well liked");
  await expect(page.locator(".tonight-pick").getByText("On Netflix")).toBeVisible();
  await page.goto("/browse"); // the services are remembered for the filters too
  await page.locator("summary:visible", { hasText: "Filters" }).click();
  await page.getByLabel("Streaming in India").selectOption("mine");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.getByText("Streaming on Netflix in India")).toBeVisible();

  await join(page, "/join?next=/movie/2");
  await page.getByRole("button", { name: "Want to watch Monsoon Heist" }).click();
  await expect(page.getByRole("button", { name: "Want to watch Monsoon Heist" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/movie/1");
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByRole("button", { name: "✓ Seen" })).toBeVisible();
  await page.goto("/tonight");
  await expect(page.getByRole("checkbox", { name: "Netflix" })).toBeChecked();
  await page.getByRole("button", { name: "Find me something" }).click();
  await expect(page.locator(".tonight-pick .why")).toHaveText("On your want list");
  await expect(page.locator(".tonight-pick h2")).toHaveText("Monsoon Heist");
  await expect(page.locator(".grid .name", { hasText: "The Last Local Train" })).toHaveCount(0); // seen already
  await page.getByRole("link", { name: "Show me something else" }).click();
  await expect(page).toHaveURL(/go=2/);
  await page.setViewportSize({ width: 360, height: 740 });
  await passesRules(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.goto("/tonight?go=1&on=119");
  await expect(page.getByRole("heading", { name: "Nothing fits all of that" })).toBeVisible();

  // Browse can leave out what's been seen, and go by length
  await page.goto("/browse");
  await expect(page.getByRole("link", { name: /The Last Local Train/ })).toBeVisible();
  await page.locator("summary:visible", { hasText: "Filters" }).click();
  await page.getByLabel("Hide what I've seen").check();
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page).toHaveURL(/hide=seen/);
  await expect(page.getByRole("link", { name: /Monsoon Heist/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /The Last Local Train/ })).toHaveCount(0);
  await page.goto("/browse?time=90");
  await expect(page.locator(".card:visible")).toHaveCount(1);
});

test("pick together: ask, agree, see what's on both lists, and stop", async ({ page, browser }) => {
  const ann = await join(page, "/join?next=/movie/2");
  const other = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  const bob = await join(other, "/join?next=/movie/2");
  const press = async (p: Page, name: string | RegExp) => {
    const saved = p.waitForResponse((r) => r.request().method() === "POST");
    await p.getByRole("button", { name }).first().click();
    await (await saved).finished();
  };
  for (const p of [page, other]) await press(p, "Want to watch Monsoon Heist");
  await page.goto(`/user/${bob.name}`);
  await press(page, `Follow ${bob.name}`);
  await page.goto(`/user/${bob.name}/together`);
  await expect(page.getByText("doesn't follow you yet")).toBeVisible();
  await other.goto(`/user/${ann.name}`);
  await press(other, `Follow ${ann.name}`);
  await page.goto(`/user/${bob.name}`);
  await page.getByRole("link", { name: "Pick together" }).click();
  await expect(page.getByRole("heading", { name: `Pick something with ${bob.name}` })).toBeVisible();
  await passesRules(page);
  await page.getByRole("button", { name: `Ask ${bob.name}` }).click();
  await expect(page.getByText(`It starts when ${bob.name} says yes`)).toBeVisible();

  await other.goto("/notifications");
  await other.getByRole("link", { name: new RegExp(`${ann.name} wants to pick something`) }).click();
  await expect(other.getByRole("heading", { name: `Pick something with ${ann.name}` })).toBeVisible();
  await passesRules(other);
  await other.getByRole("button", { name: "Yes, let's pick" }).click();
  await expect(other.getByRole("heading", { name: `You and ${ann.name} both want to watch` })).toBeVisible();
  await expect(other.getByRole("link", { name: /Monsoon Heist/ })).toBeVisible();
  await passesRules(other);
  expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page.goto("/movie/1");
  await press(page, "Want to watch The Last Local Train");
  await other.goto("/movie/1");
  await press(other, "Want to watch The Last Local Train");
  await page.goto("/following?show=together");
  await expect(page.getByText("2 titles")).toBeVisible();
  await passesRules(page);
  await page.getByRole("link", { name: `Open ${bob.name}` }).click();
  await page.getByRole("link", { name: "Pick one for us" }).click();
  const first = await page.locator(".tonight-pick h2").textContent();
  await page.getByRole("link", { name: "Pick another" }).click();
  await expect(page.locator(".tonight-pick h2")).not.toHaveText(first!);
  await passesRules(page);
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Stop picking together" }).click();
  await expect(page.getByRole("button", { name: `Ask ${bob.name}` })).toBeVisible();
  await other.goto(`/user/${ann.name}/together`);
  await expect(other.getByText("Monsoon Heist")).toHaveCount(0);
});

test("a poll in a room: ask, vote, change it, and only if you've seen it", async ({ page, browser }) => {
  const admin = database();
  const film = 500_000_000 + Math.floor(Math.random() * 400_000_000);
  const { name } = await join(page, `/join?next=/movie/${film}`);
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByRole("button", { name: "✓ Seen" })).toBeVisible();
  await admin.from("profiles").update({ role: "superadmin" }).eq("username", name);
  await page.goto(`/movie/${film}`);
  await page.getByRole("button", { name: "Open it now" }).click();
  await page.getByRole("button", { name: "Start a poll" }).click();
  await page.getByLabel("Ask the room").fill("Was the ending earned?");
  await page.getByLabel("Choice 1").fill("Yes");
  await page.getByLabel("Choice 2").fill("yes");
  await expect(page.getByText("Two of those are the same.")).toBeVisible();
  await page.getByLabel("Choice 2").fill("No");
  await page.getByRole("button", { name: "Add a choice" }).click();
  await page.getByLabel("Choice 3").fill("I need to see it again");
  await passesRules(page);
  await page.getByRole("button", { name: "Post poll" }).click();
  await expect(page.locator(".poll:visible")).toContainText("Vote to see how it's going");

  // Someone who hasn't seen it watches but can't vote
  const other = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  await join(other, `/join?next=${new URL(page.url()).pathname}`);
  await other.getByRole("button", { name: "Spoil it, let me in" }).click();
  await expect(other.locator(".poll:visible")).toContainText("Only people who've seen it can vote");
  await expect(other.getByRole("button", { name: "Start a poll" })).toHaveCount(0);
  await expect(async () => { await page.locator(".poll:visible").getByRole("button", { name: /^(No|I need)/ }).first().click(); await expect(other.locator(".poll:visible")).toContainText("100%", { timeout: 1500 }); }).toPass({ timeout: 15_000 });
  const room = other.url();
  await other.goto(`/movie/${film}`);
  await other.getByRole("button", { name: "Mark as seen" }).click();
  await expect(other.getByRole("button", { name: "✓ Seen" })).toBeVisible();
  // The room's own refresh was asked for before the vote and answers after it: the vote has to stay.
  let asked = () => {}, answer = () => {};
  const waiting = new Promise<void>((r) => { asked = r; }), voted = new Promise<void>((r) => { answer = r; });
  await other.route("**/rpc/list_messages", async (route) => { const response = await route.fetch(); asked(); await voted; await route.fulfill({ response }); });
  await other.goto(room);
  await waiting;
  await other.locator(".poll:visible").getByRole("button", { name: "Yes" }).click();
  await expect(other.locator(".poll:visible").getByRole("button", { name: /Yes/ })).toContainText("50%");
  const late = other.waitForResponse("**/rpc/list_messages");
  answer();
  await (await late).finished();
  await other.waitForTimeout(300);
  await other.unroute("**/rpc/list_messages");
  await expect(page.locator(".poll:visible")).toContainText("2 votes");
  await expect(other.locator(".poll:visible").getByRole("button", { name: /Yes/ })).toContainText("50%");
  await page.locator(".poll:visible").getByRole("button", { name: /Yes/ }).click();
  await expect(other.locator(".poll:visible").getByRole("button", { name: /Yes/ })).toContainText("100%");
  await passesRules(page);
  await passesRules(other);
  expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("welcome: pick films you love, get suggestions, and the nudge goes away", async ({ page }) => {
  const { name } = await join(page);
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("button", { name: "See suggestions" })).toBeDisabled();
  await page.goto("/");
  await page.getByRole("link", { name: /Tell us a few films you love/ }).click();
  await page.getByLabel("Not here? Search for it").fill("monsoon");
  await expect(page.locator(".welcome-grid .card")).toHaveCount(1);
  await page.getByRole("button", { name: /Monsoon Heist/ }).click();
  await page.getByLabel("Not here? Search for it").fill("");
  await expect(page.getByRole("button", { name: /Monsoon Heist/ })).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 360, height: 480 }); // short, so the bar has to stay clear of the tabs
  await passesRules(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("button", { name: "See suggestions" }).click();
  await expect(page.getByRole("heading", { name: "You might like these" })).toBeVisible();
  await expect(page.getByRole("link", { name: /The Last Local Train/ })).toBeVisible();
  await passesRules(page);
  await page.goto(`/user/${name}`);
  await expect(page.getByRole("link", { name: /Monsoon Heist/ })).toBeVisible();
  await page.goto("/seen?show=diary"); // no day was given, so the diary doesn't make one up
  await expect(page.getByRole("link", { name: /Monsoon Heist/ })).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Because you liked Monsoon Heist" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Tell us a few films/ })).toHaveCount(0);
});

test("an attacker's tricks: framing, stolen cookies, scripts in words, bad links, other sites", async ({ page, browser, request, baseURL }) => {
  const refused: string[] = [];
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text()); });
  for (const path of ["/", "/movie/1", "/signin", "/search/suggest?q=train"]) {
    const h = (await request.get(path)).headers();
    expect(h["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(h["x-frame-options"], path).toBe("DENY");
    expect(h["x-content-type-options"], path).toBe("nosniff");
    expect(h["x-powered-by"], path).toBeUndefined();
  }
  // Joining by way of a link to another site ends up on ours
  const { name } = await join(page, "/join?next=//evil.example/x");
  expect(new URL(page.url()).origin).toBe(baseURL);
  const saved = (await page.context().cookies()).filter((c) => c.name.startsWith("sb-"));
  expect(saved.length).toBeGreaterThan(0);
  expect(saved.every((c) => c.httpOnly && c.sameSite === "Lax")).toBe(true);
  expect(await page.evaluate(() => document.cookie)).not.toContain("sb-");

  // Code in a review and a username search is only ever words
  const nasty = `<img src=x onerror="document.title='owned'"><script>document.title='owned'</script> [x](javascript:alert(1))`;
  await page.goto("/movie/1");
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await page.getByLabel("Review The Last Local Train").fill(`${nasty}\u202e\u200b flipped`);
  await page.getByRole("button", { name: "Post review" }).click();
  await expect(page.locator(".review-list, .reviews").getByText("onerror=").first()).toBeVisible();
  await page.goto(`/user/${name}`);
  const shown = await page.locator(".review-list").textContent();
  expect(shown).toContain("<script>");
  expect(shown).not.toMatch(/[\u202e\u200b]/);
  await page.goto(`/search?q=${encodeURIComponent(nasty)}`);
  await expect(page.locator("h1")).toContainText("<img");
  expect(await page.title()).not.toBe("owned");

  expect((await request.get("/movie/%E0%A4%A")).status()).toBe(404);

  // Every ordinary page loads without the browser having to refuse anything, trailer included
  for (const path of ["/", "/browse", "/tonight", "/rooms", "/seen", "/welcome", "/account", "/person/9"]) { await page.goto(path); await expect(page.locator("main h1:visible, main h2:visible").first()).toBeVisible(); }
  expect(refused).toEqual([]);

  // Another site can't press our buttons with your sign-in, and somebody else can't get your copy
  const action = await page.context().request.post("/account", { headers: { origin: "https://evil.example", "next-action": "0".repeat(42), "content-type": "text/plain" }, data: "[]" });
  expect(action.status()).toBeGreaterThanOrEqual(400);
  expect((await page.context().request.get("/account/data")).status()).toBe(200);
  expect((await (await browser.newContext()).request.get("/account/data")).status()).toBe(401);
});

test("a room night: plan it, others join, and the room opens for it", async ({ page, browser }) => {
  const admin = database(), film = 500_000_000 + Math.floor(Math.random() * 400_000_000);
  await join(page, `/join?next=/movie/${film}`);
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await page.getByRole("button", { name: "Plan a room night" }).click();
  await page.getByLabel("When shall we talk about it?").fill("2031-01-01T20:00");
  await page.getByRole("button", { name: "Plan it" }).click(); // the browser itself says it's too far away
  await expect(page.locator(".night:visible")).toHaveCount(0);
  const tomorrow = await page.evaluate(() => { const d = new Date(Date.now() + 86_400_000); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 11) + "20:00"; });
  await page.getByLabel("When shall we talk about it?").fill(tomorrow);
  await page.getByRole("button", { name: "Plan it" }).click();
  const night = page.locator(".night:visible");
  await expect(night).toContainText("8:00 pm");
  await expect(night).toContainText("1 person is coming. The room opens if 4 more say yes.");
  await passesRules(page);

  // Someone who hasn't seen it finds it on Rooms and says yes
  const bob = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  await join(bob);
  await bob.goto("/rooms");
  const row = bob.locator(".night:visible", { hasText: `Night Bus ${film}` });
  await row.getByRole("button", { name: /^I'm coming/ }).click();
  await expect(row).toContainText("2 people are coming");
  await expect(row.getByRole("button", { name: /^✓ Coming/ })).toBeVisible();
  await expect(row.getByRole("button", { name: /Call it off/ })).toHaveCount(0);
  await passesRules(bob);
  expect(await bob.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const { data: planned } = await admin.from("nights").select("id, room_id, rooms!inner(titles!inner(tmdb_id))").eq("rooms.titles.tmdb_id", film).single();
  await bob.goto(`/room/${planned!.room_id}`); // early: a waiting page, not an error
  await expect(bob.getByText("This room isn't open yet")).toBeVisible();

  // Three more make five. The moment comes, and the door opens by itself.
  await Promise.all([1, 2, 3].map(async () => {
    const username = unique();
    const { data } = await admin.auth.admin.createUser({ email: `${username}@example.com`, email_confirm: true, user_metadata: { username, adult_confirmed: true } });
    expect((await admin.rpc("join_night", { p_user: data.user!.id, p_night: planned!.id, p_on: true })).error).toBeNull();
  }));
  sql(`update public.nights set starts_at = now() + interval '6 seconds' where id = ${planned!.id};`);
  await bob.reload();
  await expect(bob.getByRole("heading", { name: "Spoilers ahead" })).toBeVisible({ timeout: 15_000 });
  await page.goto("/notifications");
  await expect(page.locator(".notes")).toContainText(`Room night: Night Bus ${film}`);
  await page.getByRole("link", { name: /Room night: Night Bus/ }).click();
  await expect(page.getByLabel("Your message", { exact: true })).toBeVisible();
  await expect(page.locator(".night:visible")).toContainText("On now");
});

test("watching together: count down, press play, chat with the minute on it, pause and end", async ({ page, browser }) => {
  const admin = database(), film = 500_000_000 + Math.floor(Math.random() * 400_000_000);
  const { name } = await join(page, `/join?next=/movie/${film}`);
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByRole("button", { name: "✓ Seen" })).toBeVisible();
  await admin.from("profiles").update({ role: "superadmin" }).eq("username", name);
  await page.goto(`/movie/${film}`);
  await page.getByRole("button", { name: "Open it now" }).click();
  await page.getByRole("button", { name: "Watch together" }).click();
  await expect(page.getByText("Nothing plays here")).toBeVisible();
  await passesRules(page);
  const other = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  await join(other, `/join?next=${new URL(page.url()).pathname}`);
  await other.getByRole("button", { name: "Spoil it, let me in" }).click();
  await expect(other.getByLabel("Your message", { exact: true })).toBeVisible();
  await admin.from("profiles").update({ role: "member" }).eq("username", name); // from here on, just somebody who started one
  await page.getByRole("button", { name: "5 min", exact: true }).click();
  const [mine, theirs] = [page, other].map((p) => p.locator(".showing:visible"));
  await expect(mine).toContainText(/[45]:\d\d until everyone presses play/);
  await expect(theirs).toContainText(`1 person is in, started by ${name}`);
  await expect(theirs.getByRole("button")).toHaveCount(1); // only whoever started it runs the clock
  await theirs.getByRole("button", { name: "I'm in" }).click();
  await expect(mine).toContainText("2 people are in, started by you");
  await passesRules(other);
  const room = Number(page.url().split("/").pop());
  const move = async (by: string) => { sql(`update public.showings set starts_at = now() - interval '${by}' where room_id = ${room};`); for (const p of [page, other]) await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); };
  await move("-2 seconds");
  await expect(theirs).toContainText("Press play now");
  await passesRules(other);
  await move("65 minutes");
  await expect(theirs).toContainText("1:05:0");
  await expect(theirs).toContainText("in, of 1h 40m");
  await other.getByLabel("Your message", { exact: true }).fill("did you see that");
  await other.keyboard.press("Enter");
  await expect(page.locator(".msg:visible", { hasText: "did you see that" })).toContainText("1h 5m in");
  await expect(other.locator(".msg:visible", { hasText: "did you see that" })).toContainText("1h 5m in");
  await mine.getByRole("button", { name: "Pause" }).click();
  await expect(theirs).toContainText("Paused for everyone");
  await mine.getByRole("button", { name: "Carry on" }).click();
  await expect(theirs).not.toContainText("Paused");
  await page.goto("/rooms");
  await expect(page.locator(".room-card:visible", { hasText: `Night Bus ${film}` }).first()).toContainText("Watching it together now. 2 people are in");
  await page.goBack();
  await move("100 minutes");
  await expect(theirs).toContainText("That's the end. What did everyone think?");
  await mine.getByRole("button", { name: "Close" }).click();
  await expect(theirs).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Watch together" })).toBeVisible();
  expect(await other.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight])).toEqual([true, true]);
});

test("a room opens where you left off", async ({ page }) => {
  const admin = database(), film = 500_000_000 + Math.floor(Math.random() * 400_000_000), username = unique();
  const { data } = await admin.auth.admin.createUser({ email: `${username}@example.com`, email_confirm: true, user_metadata: { username, adult_confirmed: true } });
  const spot = { p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null };
  await admin.rpc("mark_seen", { p_user: data.user!.id, p_type: "movie", p_tmdb_id: film, p_name: `Night Bus ${film}`, p_poster: null, p_year: 2026, p_season: null, p_episodes: null });
  await admin.rpc("ask_for_room", { p_user: data.user!.id, ...spot });
  const { data: r } = await admin.from("rooms").select("id, titles!inner(tmdb_id)").eq("titles.tmdb_id", film).single();
  sql(`update public.rooms set status = 'open', opened_at = now() where id = ${r!.id};`);
  const say = (from: number, to: number) => sql(`insert into public.messages (room_id, user_id, body) select ${r!.id}, '${data.user!.id}', 'line ' || n || ' of the night' from generate_series(${from}, ${to}) n;`);
  say(1, 3);
  await join(page, `/join?next=/room/${r!.id}`);
  await page.getByRole("button", { name: "Spoil it, let me in" }).click();
  const line = page.getByText("New since you were here"), card = page.locator(".room-card:visible", { hasText: `Night Bus ${film}` }).first();
  await expect(page.locator(".msg:visible")).toHaveCount(3);
  await expect(line).toHaveCount(0); // a first visit has nothing to catch up on
  await expect.poll(async () => (await admin.from("room_reads").select("last_id").eq("room_id", r!.id)).data?.length).toBe(1);
  await page.goto("/rooms");
  await expect(card).toContainText("You're all caught up");
  say(4, 33);
  await page.goto("/rooms");
  await expect(card).toContainText("30 new");
  await passesRules(page);
  await card.click();
  await expect(line).toBeInViewport();
  await expect(page.locator(".msg:visible", { hasText: "line 4 of" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "30 new messages" })).toBeVisible();
  await passesRules(page);
  await page.getByRole("button", { name: "30 new messages" }).click();
  await expect(page.locator(".msg:visible").last()).toBeInViewport();
  await expect(async () => { await page.goto("/rooms"); await expect(card).toContainText("all caught up", { timeout: 500 }); }).toPass({ timeout: 10_000 });

  // More than a page behind
  say(34, 160);
  await page.goto(`/room/${r!.id}`);
  await page.getByRole("button", { name: "Go to where you left off" }).click();
  await expect(page.locator(".msg:visible", { hasText: "line 34 of" })).toBeInViewport();
  await expect(line).toHaveCount(1);
  await page.locator(".log:visible").press("Home");
  await expect(page.getByRole("button", { name: "Earlier messages" }).or(page.locator(".msg:visible", { hasText: "line 1 of" })).first()).toBeVisible();
});

test("highlights: a quiet room's best-liked messages, covered if you haven't seen it", async ({ page }) => {
  const admin = database(), film = 500_000_000 + Math.floor(Math.random() * 400_000_000);
  const people = await Promise.all([1, 2, 3].map(async () => {
    const username = unique();
    const { data } = await admin.auth.admin.createUser({ email: `${username}@example.com`, email_confirm: true, user_metadata: { username, adult_confirmed: true } });
    await admin.rpc("mark_seen", { p_user: data.user!.id, p_type: "movie", p_tmdb_id: film, p_name: `Night Bus ${film}`, p_poster: null, p_year: 2026, p_season: null, p_episodes: null });
    await admin.rpc("ask_for_room", { p_user: data.user!.id, p_type: "movie", p_tmdb_id: film, p_season: null, p_episode: null });
    return data.user!.id;
  }));
  const { data: room } = await admin.from("rooms").select("id, titles!inner(tmdb_id)").eq("titles.tmdb_id", film).single();
  sql(`update public.rooms set status = 'open', opened_at = now() where id = ${room!.id};`);
  const { data: m } = await admin.rpc("post_message", { p_user: people[0], p_room: room!.id, p_body: "The driver never blinked", p_hold_reason: null }).single<{ id: number }>();
  for (const p of people.slice(1)) await admin.rpc("react", { p_user: p, p_message: m!.id, p_emoji: "😮", p_on: true });
  sql(`update public.rooms set status = 'locked' where id = ${room!.id};`);
  await page.goto(`/movie/${film}`);
  await expect(page.getByRole("heading", { name: "Reviews" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "From the room" })).toHaveCount(0); // members only
  await join(page, `/join?next=/movie/${film}`);
  await expect(page.getByRole("heading", { name: "From the room" })).toBeVisible();
  await passesRules(page);
  await page.getByRole("button", { name: /Spoiler. Tap to see: message by/ }).click();
  await expect(page.locator(".highlights:visible")).toContainText("The driver never blinked");
  await expect(page.locator(".highlights:visible")).toContainText("😮 2");
});

test("replies to a review: answer it, hear about it, hide a spoiler, report, moderate", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const admin = database();
  const word = unique();
  await join(page, "/join?next=/movie/2");
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await page.getByLabel("Review Monsoon Heist").fill(`${word} loved the rain`);
  await page.getByRole("button", { name: "Post review" }).click();
  await expect(page.getByRole("heading", { name: "Your review" })).toBeVisible();

  // Bob hasn't seen it and can still ask
  const bob = await (await browser.newContext()).newPage();
  const { name: bobName } = await join(bob, "/join?next=" + encodeURIComponent("/movie/2?sort=new"));
  const there = review(bob, word);
  await there.getByRole("button", { name: /^Reply/ }).click();
  const box = there.getByRole("textbox", { name: /^Reply to/ });
  await expect(box).toBeFocused();
  await box.fill("Is it worth seeing in a cinema?");
  await there.getByRole("button", { name: "Send reply" }).click();
  await expect(there.locator(".replies li")).toHaveCount(1);
  await expect(there.getByRole("button", { name: /^1 reply/ })).toBeVisible();
  await box.fill("So the driver did it");
  await there.getByLabel("It has a spoiler").check();
  await there.getByRole("button", { name: "Send reply" }).click();
  await expect(there.locator(".replies li")).toHaveCount(2);
  await box.fill("watch at https://bad.example/free");
  await there.getByRole("button", { name: "Send reply" }).click();
  await expect(there.getByText("New accounts can't post links")).toBeVisible();
  await passesRules(bob);

  // Ann hears about it, goes to the review, and the spoiler is covered both in the bell and there
  await page.goto("/notifications");
  await expect(page.locator("main")).toContainText("Is it worth seeing in a cinema?");
  await expect(page.locator("main")).not.toContainText("the driver did it");
  await passesRules(page);
  await page.getByRole("link", { name: /replied to your review/ }).first().click();
  await expect(page).toHaveURL(/\/review\/\d+$/);
  const replies = page.locator(".replies li:visible");
  await expect(replies).toHaveCount(2);
  await expect(replies.nth(1).getByRole("button", { name: /^Spoiler/  })).toBeVisible();
  await passesRules(page);
  await page.getByRole("textbox", { name: /^Reply to/ }).fill("Yes, for the sound");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(replies).toHaveCount(3);
  page.once("dialog", (d) => d.accept());
  await replies.nth(2).getByRole("button", { name: /^Delete/ }).click();
  await expect(replies).toHaveCount(2);
  await replies.nth(0).getByRole("button", { name: /^Report/ }).click();
  await replies.nth(0).getByLabel("Abuse or hate").check();
  await replies.nth(0).getByRole("button", { name: "Send report" }).click();
  await expect(replies.nth(0).getByText("Reported. A moderator will look at it.")).toBeVisible();

  // A visitor reads, and is asked to sign in to answer
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(page.url());
  await expect(visitor.locator(".replies li:visible")).toHaveCount(2);
  await expect(visitor.getByRole("link", { name: "Sign in to reply" })).toBeVisible();

  // Another person, a moderator, removes it
  const mod = await (await browser.newContext()).newPage();
  const { name: modName } = await join(mod, "/join");
  await admin.from("profiles").update({ role: "moderator" }).eq("username", modName);
  await mod.goto("/mod?show=replies");
  const item = mod.locator(".queue > li:visible", { hasText: bobName });
  await expect(item).toContainText("Reported once");
  await passesRules(mod);
  await item.getByRole("button", { name: "Remove" }).click();
  await expect(item).toHaveCount(0);
  await visitor.reload();
  await expect(visitor.locator(".replies li:visible")).toHaveCount(1);
});

test("a shared list: invite a friend, they join and add, then leave", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const admin = database();
  const ann = await join(page, "/join?next=/list/new");
  await page.goto("/list/new");
  await page.getByLabel("Name").fill("Rainy nights");
  await page.getByRole("button", { name: "Make list" }).click();
  await expect(page.getByText("You can invite people once you follow each other.")).toBeVisible();
  const other = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  const bob = await join(other, "/join");
  const ids = Object.fromEntries((await admin.from("profiles").select("id, username").in("username", [ann.name, bob.name])).data!.map((p) => [p.username, p.id]));
  await admin.rpc("set_follow", { p_user: ids[ann.name], p_username: bob.name, p_on: true });
  await admin.rpc("set_follow", { p_user: ids[bob.name], p_username: ann.name, p_on: true });
  await page.reload();
  await page.getByLabel("Someone who follows you back").selectOption(bob.name);
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const on = page.getByRole("list", { name: "People on this list" });
  await expect(on).toContainText("Invited");
  await passesRules(page);

  await other.goto("/notifications");
  await other.getByRole("link", { name: /invited you to add to their list Rainy nights/ }).click();
  await expect(other.getByRole("heading", { name: `${ann.name} invited you to add to this list` })).toBeVisible();
  await passesRules(other);
  await other.getByRole("button", { name: "Join the list" }).click();
  await other.getByRole("link", { name: "Add titles" }).click();
  await other.getByLabel("Add a film or show").fill("monsoon");
  await other.getByRole("button", { name: "Add Monsoon Heist" }).click();
  await expect(other.getByRole("list", { name: "On this list" })).toContainText(`added by ${bob.name}`);
  await expect(other.getByRole("button", { name: "Delete this list" })).toHaveCount(0);
  await passesRules(other);
  await other.goto("/seen?show=lists");
  await expect(other.getByText(`1 title, by ${ann.name}`)).toBeVisible();

  await page.goto("/notifications");
  await expect(page.locator("main")).toContainText(`${bob.name} joined your list Rainy nights`);
  await other.getByRole("link", { name: /Rainy nights/ }).click();
  other.once("dialog", (d) => d.accept());
  await other.getByRole("button", { name: "Leave list" }).click();
  await expect(other.getByRole("heading", { name: "We can't find that one" })).toBeVisible();
});

test("compare taste: ask, agree, see how alike, and stop", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const admin = database();
  const ann = await join(page, "/join");
  const other = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  const bob = await join(other, "/join");
  const ids = Object.fromEntries((await admin.from("profiles").select("id, username").in("username", [ann.name, bob.name])).data!.map((p) => [p.username, p.id]));
  for (const [a, b] of [[ann, bob], [bob, ann]]) await admin.rpc("set_follow", { p_user: ids[a.name], p_username: b.name, p_on: true });
  const rate = async (n: number, name: string, a: number, b: number) => {
    for (const [who, value] of [[ann, a], [bob, b]] as const) {
      await admin.rpc("mark_seen", { p_user: ids[who.name], p_type: "movie", p_tmdb_id: n, p_name: name, p_poster: null, p_year: 2020, p_season: null, p_episodes: null });
      expect((await admin.rpc("rate", { p_user: ids[who.name], p_type: "movie", p_tmdb_id: n, p_season: null, p_value: value })).error).toBeNull();
    }
  };
  for (const [n, a, b] of [[901, 9, 9], [902, 8, 10], [903, 10, 1], [904, 5, 5]]) await rate(n, `Taste ${n}`, a, b);
  await page.goto(`/user/${bob.name}`);
  await page.getByRole("link", { name: "Compare taste" }).click();
  await passesRules(page);
  await page.getByRole("button", { name: `Ask ${bob.name}` }).click();
  await expect(page.getByText(`It starts when ${bob.name} says yes`)).toBeVisible();
  await other.goto("/notifications");
  await other.getByRole("link", { name: new RegExp(`${ann.name} wants to compare taste`) }).click();
  await other.getByRole("button", { name: "Yes, compare" }).click();
  await expect(other.getByRole("heading", { name: "Not enough to go on yet" })).toBeVisible();
  await rate(905, "Taste 905", 6, 6);
  await other.reload();
  await expect(other.getByRole("heading", { name: `You and ${ann.name} are 76% alike` })).toBeVisible();
  await expect(other.locator(".versus:visible").last().locator("li").first()).toContainText(`You 1${ann.name} 10`);
  await passesRules(other);
  expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.goto("/following?show=together");
  await expect(page.getByText("76% alike")).toBeVisible();
  await passesRules(page);
  await page.getByRole("link", { name: `Compare ${bob.name}` }).click();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Stop comparing" }).click();
  await expect(page.getByRole("button", { name: `Ask ${bob.name}` })).toBeVisible();
});

test("a film series: in order, what you've seen and what's next", async ({ page }) => {
  await join(page, "/join?next=/movie/3");
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByRole("button", { name: /Seen/ }).first()).toBeVisible();
  await page.getByRole("link", { name: "All 3 in order" }).click();
  await expect(page.getByRole("heading", { name: "The Night Train" })).toBeVisible();
  await expect(page.locator(".grid:visible .name")).toHaveText(["Quiet Orbit", "The Last Local Train", "Not Out Yet"]);
  await expect(page.getByText("You've seen 1 of 2")).toBeVisible();
  await expect(page.getByText("1 not out yet")).toBeVisible();
  await passesRules(page);
  await page.getByRole("link", { name: "Next: The Last Local Train" }).click();
  await page.getByRole("button", { name: "Mark as seen" }).click();
  await expect(page.getByRole("button", { name: /Seen/ }).first()).toBeVisible();
  await page.goto("/series/700");
  await expect(page.getByText("You're all caught up")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Next:/ })).toHaveCount(0);
  await page.goto("/series/701");
  await expect(page.getByRole("heading", { name: "We can't find that one" })).toBeVisible();
});

test("follow a director: what's coming, the bell, and stopping", async ({ page }) => {
  await page.goto("/person/10");
  await expect(page.getByRole("link", { name: "Follow", exact: true })).toHaveAttribute("href", "/signin?next=/person/10");
  const { name } = await join(page, "/join?next=/person/10");
  await page.goto("/person/10");
  const saved = page.waitForResponse((r) => r.request().method() === "POST");
  await page.getByRole("button", { name: "Follow Meera Sen" }).click();
  await (await saved).finished();
  await expect(page.getByRole("button", { name: "Following Meera Sen" })).toBeVisible();
  await passesRules(page);
  await page.goto("/following");
  await page.getByRole("link", { name: "Actors and directors 1" }).click();
  await expect(page.locator(".shelf:visible .card")).toContainText(["1 Jan 2099, Meera Sen"]);
  await expect(page.getByText(/^\d+ coming up$/)).toBeVisible(); // more than one if this ran before
  await passesRules(page);
  // The daily check finds a new film
  const admin = database(), film = 500_000_000 + Math.floor(Math.random() * 400_000_000); // new each run, so it is news each run
  expect((await admin.rpc("refresh_star", { p_star: { id: 10, name: "Meera Sen", photo: null, works: [{ type: "movie", id: 4, name: "Not Out Yet", poster: null, date: "2099-01-01" }, { type: "movie", id: film, name: `Quiet ${name}`, poster: null, date: "2098-01-01" }] } })).error).toBeNull();
  await page.goto("/notifications");
  await expect(page.getByRole("link", { name: `Meera Sen has something new coming: Quiet ${name}` })).toHaveAttribute("href", `/movie/${film}`);
  await passesRules(page);
  await page.goto("/following?show=stars");
  await page.getByRole("button", { name: "Following Meera Sen" }).click();
  await expect(page.getByText("Follow actors, directors and writers to see")).toBeVisible();
});
