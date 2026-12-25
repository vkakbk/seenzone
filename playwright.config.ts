import { defineConfig } from "@playwright/test";

const port = 3101;
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  workers: 3,
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  webServer: [
    { command: "node tests/mock-tmdb.mjs", port: 3199 },
    { command: `npx next start -p ${port}`, port, env: { TMDB_API_URL: "http://127.0.0.1:3199", TMDB_ACCESS_TOKEN: "test" } },
  ],
});
