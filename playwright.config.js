import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.js",
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1512, height: 982 },
  },
  webServer: {
    command: "PORT=4173 node server.mjs",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: true,
    env: { OTOME_DATA_DIR: ".e2e-data" },
  },
  timeout: 30000,
});
