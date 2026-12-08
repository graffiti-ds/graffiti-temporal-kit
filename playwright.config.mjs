/**
 * Configures browser compatibility tests for the assembled TemporalKit playground.
 *
 * Tests run against Chromium, Firefox and WebKit with consistent locale and time-zone settings
 * to ensure reproducible formatting results across browser engines.
 *
 * The local web server serves the assembled playground under the same repository-specific
 * URL path used by GitHub Pages. This verifies resource resolution and native ECMAScript
 * module loading under realistic deployment conditions.
 *
 * npm run test:browser builds the playground; CI runs Playwright against the downloaded site.
 */

import { defineConfig } from "@playwright/test";

/** Local playground URL reproducing the GitHub Pages repository path. */
const basePath = "/graffiti.temporal-kit/";
const baseURL = `http://127.0.0.1:4173${basePath}`;

export default defineConfig({
  testDir: "./tests/browser",

  // Prevent accidentally committed exclusive tests from bypassing the remaining tests in CI.
  forbidOnly: Boolean(process.env.CI),

  // Keep browser test artifacts and diagnostic reports separate from publishable output.
  outputDir: "artifacts/reports/browser/results",

  reporter: [["list"], ["html", { open: "never", outputFolder: "artifacts/reports/browser/html" }]],

  use: {
    baseURL,

    // Establish deterministic defaults independently of the host system's regional settings.
    locale: "en-GB",
    timezoneId: "UTC",

    // Retain diagnostic artifacts only for failed tests to limit storage consumption.
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },

  // Execute the same test suite against all three supported browser engines.
  projects: ["chromium", "firefox", "webkit"].map((browserName) => ({
    name: browserName,
    use: { browserName }
  })),

  // Serve the assembled deployment artifact without rebuilding it, ensuring that browser
  // tests exercise the same output intended for publication.
  webServer: {
    command: "node scripts/playground/serve.mjs",
    env: { PORT: "4173", PLAYGROUND_BASE_PATH: basePath },
    url: baseURL,

    // Always start a dedicated server to avoid testing an unrelated or outdated instance.
    reuseExistingServer: false
  }
});
