// Screen-reader and keyboard checks on every kind of page, on a phone and a computer.
import { expect, type Page } from "@playwright/test";
import { join, passesRules, test } from "./join";

async function check(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("main h1:visible").first()).toBeVisible();
  await expect(page.locator(".waiting:visible")).toHaveCount(0);
  await passesRules(page);
}
const PUBLIC = ["/", "/browse", "/browse?type=tv", "/movie/1", "/tv/50", "/person/9", "/series/700", "/search", "/search?q=train", "/tonight", "/tonight?go=1", "/rooms", "/join", "/signin", "/about", "/rules", "/privacy", "/contact", "/terms", "/complaint", "/goodbye", "/nothing/here"];

for (const [device, size] of [["computer", { width: 1280, height: 800 }], ["phone", { width: 360, height: 740 }]] as const) {
  test(`signed-out pages pass the accessibility rules on a ${device}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    for (const path of PUBLIC) await check(page, path);
  });
  test(`signed-in pages pass the accessibility rules on a ${device}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    const { name } = await join(page, "/join?next=/movie/1");
    await page.getByRole("button", { name: "Mark as seen" }).click();
    await page.getByRole("button", { name: "Favourite The Last Local Train" }).click();
    await page.getByLabel("Review The Last Local Train").fill("a review with >!a secret!< in it");
    await page.getByRole("button", { name: "Post review" }).click();
    await expect(page.getByRole("heading", { name: "Your review" })).toBeVisible();
    for (const path of ["/", "/movie/1?sort=new", "/tv/50", "/seen", "/seen?show=want", "/seen?show=next", "/notifications", "/account", `/user/${name}`, `/user/${name}?show=seen`, "/rooms", "/welcome", "/following?show=together"]) await check(page, path);
  });
}

for (const [device, size] of [["computer", { width: 1280, height: 800 }], ["phone", { width: 360, height: 740 }]] as const) {
  test(`the light look passes the same rules on a ${device}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await page.addInitScript(() => localStorage.setItem("look", "light"));
    const { name } = await join(page, "/join?next=/movie/1");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(241, 243, 250)");
    await page.getByRole("button", { name: "Mark as seen" }).click();
    await page.getByRole("button", { name: "Favourite The Last Local Train" }).click();
    await page.getByLabel("Review The Last Local Train").fill("a review with >!a secret!< in it");
    await page.getByRole("button", { name: "Post review" }).click();
    await expect(page.getByRole("heading", { name: "Your review" })).toBeVisible();
    for (const path of ["/", "/movie/1?sort=new", "/tv/50", "/browse", "/person/9", "/series/700", "/tonight", "/tonight?go=1", "/search?q=train", "/seen", "/seen?show=diary", "/seen?show=want", "/seen?show=next", "/year", "/notifications", "/account", `/user/${name}`, "/rooms", "/welcome", "/following?show=stars", "/list/new", "/about", "/privacy"]) await check(page, path);
  });
}

test("the look: dark first, light or the device's when you say so, remembered here", async ({ page }) => {
  const colour = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const DARK = "rgb(11, 14, 26)", LIGHT = "rgb(241, 243, 250)";
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/about");
  await expect.poll(colour).toBe(DARK);
  const pick = page.getByRole("contentinfo").getByRole("group", { name: "Look" });
  await expect(pick.getByLabel("Dark")).toBeChecked();
  await pick.getByText("Light").click();
  await expect.poll(colour).toBe(LIGHT);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", LIGHT);
  await page.reload();
  await expect(pick.getByLabel("Light")).toBeChecked();
  expect(await colour()).toBe(LIGHT);
  await pick.getByText("Match device").click();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(colour).toBe(DARK);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(colour).toBe(LIGHT);
  await pick.getByLabel("Match device").press("ArrowRight"); // round to the first
  await expect(pick.getByLabel("Dark")).toBeChecked();
  await expect.poll(colour).toBe(DARK);
});

test("everything works from the keyboard", async ({ page }) => {
  await page.goto("/movie/1");
  await expect(page.getByRole("heading", { name: "The Last Local Train" })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
  // The trailer opens, holds the focus, closes with Escape and gives the focus back
  const trailer = page.getByRole("button", { name: "Trailer", exact: true });
  await page.route(/youtube/, (r) => r.fulfill({ contentType: "text/html", body: "player" }));
  await trailer.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trailer).toBeFocused();
  // Every stop on the way through the page shows where you are
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const lost = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      if (!el || el === document.body) return "";
      const look = (e: Element | null): boolean => !!e && getComputedStyle(e).outlineStyle !== "none";
      return look(el) || look(el.closest("label")) ? "" : el.outerHTML.slice(0, 160);
    });
    expect(lost).toBe("");
  }
});

test("can be added to a phone's home screen, and says so when there's no connection", async ({ page, context }) => {
  await page.goto("/about");
  const manifest = await (await page.request.get(await page.locator("link[rel=manifest]").getAttribute("href") ?? "")).json();
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/" });
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).headers()["content-type"]).toBe("image/png");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.goto("/browse");
  await expect(page.getByRole("heading", { name: "You're not connected" })).toBeVisible();
  await context.setOffline(false);
  await page.goto("/browse");
  await expect(page.getByRole("heading", { name: "Hot films" })).toBeVisible();
});
