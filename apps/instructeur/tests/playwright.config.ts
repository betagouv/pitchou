import { defineConfig, devices } from "@playwright/test";
import { testServers } from "./setup/testServers.ts";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 1,
  workers: 1,
  reporter: "list",
  timeout: 30_000,
  globalSetup: "./setup/e2e-global.ts",
  use: {
    baseURL: `${testServers("e2e").instructeur.origin}/`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },

  projects: [
    {
      name: "firefox",
      testIgnore: "**/dossier-cartographie.spec.ts",
      use: {
        ...devices["Desktop Firefox"],
        locale: "fr",
        timezoneId: "Europe/Paris",
      },
    },
    {
      name: "chromium-map",
      testMatch: "**/dossier-cartographie.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        locale: "fr",
        timezoneId: "Europe/Paris",
        // Software WebGL keeps this test independent of the CI host's GPU and drivers.
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
      },
    },
  ],
});
