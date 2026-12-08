/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Verifies the deployed playground as a complete browser application.
 *
 * The test exercises the actual deployment artifact beneath a repository-specific
 * URL path, reproducing the hosting structure used by GitHub Pages.
 *
 * Coverage includes application initialization, relative resource resolution,
 * stylesheet loading, interactive formatting, reset behavior and the absence
 * of browser runtime errors or failed local resource requests.
 */

import { test, expect } from "@playwright/test";

test("Deployed playground loads and formats values beneath the repository path", async ({ page }) => {
  const errors = [];

  // Collect uncaught JavaScript errors and failed local resource requests throughout
  // the test. This also detects broken relative paths in the deployment artifact.
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400 && response.url().startsWith("http://127.0.0.1:4173/")) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });

  // Navigate relative to the configured repository-specific base URL rather than
  // assuming that the playground is hosted at the root of the web server.
  await page.goto("./");

  // Verify successful initialization, complete example rendering and stylesheet loading.
  await expect(page.locator("#update")).toBeEnabled();
  await expect(page.locator("#status")).toHaveText("20 examples");
  await expect(page.locator(".result-item")).toHaveCount(20);
  await expect(page.locator(".result-value.error")).toHaveCount(0);
  expect(await page.locator("link[rel=stylesheet]").evaluate((link) => Boolean(link.sheet))).toBe(true);

  // Changing the locale and time zone must immediately update the formatted examples.
  // Use UTC to make the expected calendar date independent of the browser's time zone.
  await page.locator("#locale").selectOption("de-DE");
  await page.locator("#timeZone").selectOption("UTC");

  const date = page.locator(".result-item").filter({ has: page.getByText("date()", { exact: true }) });
  await expect(date.locator(".result-value")).toHaveText("3. Dezember 2026");

  // Verify reactive duration formatting using 125,000 milliseconds, equivalent to
  // two minutes and five seconds. The default elapsed time format omits zero hours.
  const elapsed = page.locator(".result-item").filter({ has: page.getByText("elapsedTime()", { exact: true }) });

  await page.locator("#duration").fill("125000");
  await expect(elapsed.locator(".result-value")).toHaveText("2:05");

  // Reset must restore the initial control values and regenerate the example results.
  await page.locator("#reset").click();
  await expect(page.locator("#locale")).toHaveValue("current");
  await expect(page.locator("#duration")).toHaveValue("8100000");
  await expect(page.locator("#status")).toHaveText("20 examples");

  // Ensure that initialization and all subsequent interactions completed without
  // uncaught JavaScript errors or unsuccessful local resource requests.
  expect(errors).toEqual([]);
});
