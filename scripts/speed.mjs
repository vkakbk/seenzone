// How the main pages feel on a slow phone: a mid-range processor (4x slower) on slow 4G, with nothing saved from before.
// Start the site first (npm run build, npm start).  node scripts/speed.mjs [address] [page ...]
import { chromium } from "@playwright/test";

const [site = "http://localhost:3100", ...given] = process.argv.slice(2);
const pages = given.length ? given : ["/", "/movie/693134", "/tv/1396", "/tv/1399", "/browse", "/rooms", "/tonight?go=1", "/search?q=dune"];
const LIMITS = { shown: 2500, jump: 0.1 }; // what Google calls "good"
const browser = await chromium.launch();
let bad = 0;
for (const path of pages) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage(), cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const size = { Script: 0, Image: 0, all: 0 }, kind = new Map();
  cdp.on("Network.responseReceived", (e) => kind.set(e.requestId, e.type));
  cdp.on("Network.loadingFinished", (e) => { const k = kind.get(e.requestId); if (k in size) size[k] += e.encodedDataLength; size.all += e.encodedDataLength; });
  await page.addInitScript(() => {
    window.seen = { shown: 0, what: "", jump: 0, busy: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { seen.shown = e.startTime; seen.what = `${e.element?.tagName ?? ""}.${e.element?.className ?? ""}`; } }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) seen.jump += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) seen.busy += Math.max(0, e.duration - 50); }).observe({ type: "longtask", buffered: true });
  });
  await page.goto(site + path, { waitUntil: "load", timeout: 60_000 });
  await page.waitForTimeout(2500);
  const m = await page.evaluate(() => ({ ...seen, first: performance.getEntriesByName("first-contentful-paint")[0]?.startTime, server: performance.getEntriesByType("navigation")[0].responseStart }));
  const slow = m.shown > LIMITS.shown || m.jump > LIMITS.jump;
  if (slow) bad++;
  const kb = (n) => `${Math.round(n / 1024)} KB`;
  console.log(`${slow ? "SLOW" : "ok  "} ${path.padEnd(16)} first words ${(m.first / 1000).toFixed(1)}s, main thing ${(m.shown / 1000).toFixed(1)}s (${m.what}), jumps ${m.jump.toFixed(2)}, frozen ${Math.round(m.busy)} ms, code ${kb(size.Script)}, pictures ${kb(size.Image)}, all ${kb(size.all)}`);
  await context.close();
}
await browser.close();
process.exitCode = bad ? 1 : 0;
