/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Opens an isolated browser test document without initializing the playground UI.
 *
 * The document shares the origin of the deployed playground, allowing tests to import
 * the actual library modules under realistic browser conditions without interference
 * from playground initialization, event handlers or UI state.
 *
 * @param {import("@playwright/test").Page} page - Playwright page used for browser testing.
 * @returns {Promise<void>} Resolves when the test document has been loaded.
 */
export async function openLibraryPage(page) {
  // Intercept only the test document. All library modules and their dependencies
  // are served unchanged from the actual deployment artifact.
  await page.route("**/browser-test.html", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Library test</title>" })
  );

  await page.goto("./browser-test.html");
}
