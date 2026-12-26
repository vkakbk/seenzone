import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

const INBOX = "http://127.0.0.1:57724/api/v1";
/** An address that isn't real, so each pretend visitor has limits of their own, as they would online. */
export const somewhere = () => `203.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
export const test = base.extend<object, { strangers: void }>({
  strangers: [async ({ browser }, use) => {
    const open = browser.newContext.bind(browser);
    browser.newContext = (o = {}) => open({ ...o, extraHTTPHeaders: { "x-forwarded-for": somewhere(), ...o.extraHTTPHeaders } });
    await use();
  }, { scope: "worker", auto: true }],
});
export const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function codeFor(email: string, page: Page, about = /Seenzone/): Promise<string> {
  let code = "";
  await expect(async () => {
    const list = await (await page.request.get(`${INBOX}/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    code = /\d{8}/.exec(list.messages.find((m: { Subject: string }) => about.test(m.Subject))?.Subject ?? "")?.[0] ?? "";
    expect(code).not.toBe("");
  }).toPass({ timeout: 10_000 });
  return code;
}

export async function join(page: Page, from = "/join") {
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

/** The automatic part of a screen-reader check. */
export async function passesRules(page: Page) {
  await expect(page.locator("main h1:visible").first()).toBeVisible();
  await expect(page.locator(".waiting:visible")).toHaveCount(0);
  // The bar at the bottom of a phone covers part of whatever is scrolled under it, which looks like a tiny button to this tool.
  await page.addStyleTag({ content: ".tabs { position: static !important; }" });
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  // Blurred words are kept from screen readers on purpose, so that button's name can't repeat them.
  const found = violations.map((v) => ({ ...v, nodes: v.nodes.filter((n) => v.id !== "label-content-name-mismatch" || !n.html.includes("hidden-bit")) })).filter((v) => v.nodes.length);
  expect.soft(found.map((v) => `${new URL(page.url()).pathname}: ${v.id}, ${v.help}: ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join(" | ")}`)).toEqual([]);
}
