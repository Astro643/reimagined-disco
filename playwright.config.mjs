import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.spec.mjs",
  workers: 1,
  retries: 0,
  timeout: 90_000,
  use: { baseURL: "http://127.0.0.1:5173", trace: "retain-on-failure" },
  reporter: [["list"], ["html", { open: "never" }]],
  webServer: {
    command: "node --import remix/node-tsx e2e/server.ts",
    url: "http://127.0.0.1:5173/login",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NODE_ENV: "development",
      PORT: "5173",
      BETTER_AUTH_URL: "http://127.0.0.1:5173",
      BETTER_AUTH_SECRET: "isolated-browser-tests-not-a-production-secret",
      MAILEROO_API_KEY: "test-only",
      MAILEROO_FROM: "Controller <test@example.test>",
    },
  },
})
