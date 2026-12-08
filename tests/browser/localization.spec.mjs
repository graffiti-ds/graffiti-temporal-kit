/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Verifies localization and internationalization behavior across browser engines.
 *
 * Tests cover representative European, Middle Eastern and Asian locales, including
 * different writing systems, numbering systems and hour cycles.
 *
 * Expected localized output is derived from the browser's native Intl implementation
 * rather than hard-coded translations. This accommodates differences in ICU and CLDR
 * versions while ensuring that the library respects native formatting conventions.
 */

import { test, expect } from "@playwright/test";
import { openLibraryPage } from "../helpers/browser.mjs";

test.beforeEach(async ({ page }) => openLibraryPage(page));

// Exercise representative locales covering Latin, Arabic, Devanagari and Japanese
// writing systems, as well as different regional date and relative time conventions.
for (const locale of ["en-GB", "de-DE", "ar-EG", "hi-IN", "ja-JP"]) {
  test(`Localized output matches native Intl for ${locale}`, async ({ page }) => {
    const result = await page.evaluate(async (locale) => {
      const api = await import("./dist/index.js");
      const options = { locale, timeZone: "UTC", hourCycle: "h23" };
      const date = new Date("2026-12-03T14:30:00Z");

      // Use native Intl formatters as the reference for locale-sensitive output.
      // Fix the time zone and reference instant to ensure deterministic results.
      return {
        date: api.formatDate(date, options),
        expectedDate: new Intl.DateTimeFormat(locale, { timeZone: "UTC", hourCycle: "h23", dateStyle: "long" }).format(
          date
        ),
        relative: api.formatRelativeTime(-300000, { ...options, now: 0, unit: "minute" }),
        expectedRelative: new Intl.RelativeTimeFormat(locale).format(-5, "minute"),
        supported: api.getLocaleCapabilities(locale).baselineSupported
      };
    }, locale);

    // Confirm baseline locale support rather than accepting silent locale fallback.
    expect(result.supported).toBe(true);
    expect(result.date).toBe(result.expectedDate);
    expect(result.relative).toBe(result.expectedRelative);
  });
}

// Verify explicit numbering system overrides and all four Unicode hour cycles.
// Midnight is particularly useful because the hour cycles represent it differently.
test("Numbering systems and all four hour cycles", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const api = await import("./dist/index.js");

    // Unicode hour cycles:
    // h11: 0-11, h12: 1-12, h23: 0-23, h24: 1-24.
    const cycles = ["h11", "h12", "h23", "h24"];
    const date = new Date("2026-12-03T00:00:00Z");

    return {
      // The numbering system can be overridden independently of the selected locale.
      arab: api.formatElapsedTime(125000, { locale: "ar-EG", numberingSystem: "arab" }),
      latin: api.formatElapsedTime(125000, { locale: "ar-EG", numberingSystem: "latn" }),

      // Compare each hour cycle against native formatting to accommodate differences
      // in day-period labels, whitespace and other locale-dependent details.
      cycles: cycles.map((hourCycle) => {
        const options = { locale: "en-GB", timeZone: "UTC", hourCycle };

        return [
          api.formatTime(date, options),
          new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hourCycle, timeStyle: "medium" }).format(date)
        ];
      })
    };
  });

  // Elapsed time formatting must respect the explicitly requested digit representation.
  expect(result.arab).toBe("٢:٠٥");
  expect(result.latin).toBe("2:05");

  for (const [actual, expected] of result.cycles) expect(actual).toBe(expected);
});
