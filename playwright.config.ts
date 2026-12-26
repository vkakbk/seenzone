import { defineConfig } from "@playwright/test";

const port = 3101;
// A new address each run, so answers saved from an older pretend TMDB are never reused.
const tmdb = `http://127.0.0.1:3199/run${Date.now()}`;
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  workers: 3,
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "site", grepInvert: /@last/ }, { name: "shared settings", grep: /@last/, dependencies: ["site"] }],
  webServer: [
    { command: "node tests/mock-tmdb.mjs", port: 3199 },
    { command: `npx next start -p ${port}`, port, env: { TMDB_API_URL: tmdb, TMDB_ACCESS_TOKEN: "test", ALERT_WEBHOOK: "http://127.0.0.1:3199/alert" } },
    // The browse-only preview: no database settings at all.
    {
      command: "npx next start -p 3102", port: 3102,
      env: { TMDB_API_URL: tmdb, TMDB_ACCESS_TOKEN: "test", SEENZONE_BROWSE_ONLY: "1", SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: "" },
    },
  ],
});
