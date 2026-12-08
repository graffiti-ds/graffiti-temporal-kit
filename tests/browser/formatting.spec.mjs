/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Verifies the library's runtime behavior in real browser environments.
 *
 * Tests execute against the compiled ECMAScript modules served from the playground
 * deployment artifact rather than importing source files or using a bundler.
 *
 * Coverage includes date and time formatting, time zones, daylight saving time,
 * duration formatting, relative time, native Temporal interoperability and input validation.
 *
 * Locale-sensitive expectations are derived from the browser's native Intl implementation
 * where appropriate, avoiding assumptions about engine-specific formatting details.
 */

import { test, expect } from "@playwright/test";
import { openLibraryPage } from "../helpers/browser.mjs";

// Initialize an isolated same-origin document before each test without loading the playground UI.
test.beforeEach(async ({ page }) => openLibraryPage(page));

// Verify native ESM loading, localized formatting, date and time ranges, floating time values
// and consistency between standalone functions and configured formatter instances.
test("Native ESM imports, date/time ranges and floating inputs", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const api = await import("./dist/index.js");
    const options = { locale: "en-GB", timeZone: "UTC", hourCycle: "h23" };
    const start = new Date("2026-12-03T00:00:00Z");
    const end = new Date("2026-12-07T00:00:00Z");
    const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "long" });
    const clockEnd = new Date("2026-12-03T08:30:00Z");
    const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hourCycle: "h23", timeStyle: "short" });
    const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      hourCycle: "h23",
      dateStyle: "long",
      timeStyle: "short"
    });

    // Compare localized output against native Intl formatting. Exact punctuation,
    // whitespace and range separators may differ between browser engines.
    return {
      dateTime: api.formatDateTime(start, options),
      expectedDateTime: dateTimeFormat.format(start),
      timeRange: api.formatTimeRange(start, clockEnd, options),
      expectedTimeRange: clockFormat.formatRange(start, clockEnd),
      date: api.formatDate(start, options),
      expectedDate: dateFormat.format(start),
      range: api.formatDateRange(start, end, options),
      expectedRange: dateFormat.formatRange(start, end),

      // A floating time represents a wall-clock value and must not undergo time-zone conversion.
      time: api.formatTime("08:15", { ...options, timeZone: "Asia/Kolkata" }),
      localized: api.createDateTimeFormatter(options).date(start)
    };
  });

  expect(result.date).toBe(result.expectedDate);
  expect(result.dateTime).toBe(result.expectedDateTime);
  expect(result.timeRange).toBe(result.expectedTimeRange);
  expect(result.range).toBe(result.expectedRange);
  expect(result.time).toBe("08:15:00");
  expect(result.localized).toBe(result.date);
});

// Verify named time-zone conversion and UTC offsets immediately before and after both
// Berlin daylight saving time transitions, including a non-integral hourly offset.
test("Named time zones and both Berlin DST transitions", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { formatTime, formatUtcOffset } = await import("./dist/index.js");

    // Select the UTC instants surrounding the spring-forward and autumn-back transitions.
    const instants = ["2026-03-29T00:59:59Z", "2026-03-29T01:00:00Z", "2026-10-25T00:59:59Z", "2026-10-25T01:00:00Z"];
    const options = { locale: "en-GB", timeZone: "Europe/Berlin", hourCycle: "h23" };

    return {
      berlin: instants.map((at) => [formatTime(at, options), formatUtcOffset(options.timeZone, { at })]),
      kolkata: formatTime(instants[1], { ...options, timeZone: "Asia/Kolkata" }),
      offset: formatUtcOffset("Asia/Kolkata", { at: instants[1] })
    };
  });

  expect(result.berlin).toEqual([
    // Spring transition: the local hour from 02:00 to 03:00 is skipped.
    ["01:59:59", "UTC+01:00"],
    ["03:00:00", "UTC+02:00"],

    // Autumn transition: the local hour from 02:00 to 03:00 occurs twice.
    ["02:59:59", "UTC+02:00"],
    ["02:00:00", "UTC+01:00"]
  ]);

  expect(result.kolkata).toBe("06:30:00");
  expect(result.offset).toBe("UTC+05:30");
});

// Verify native Intl.DurationFormat integration where available and explicitly exercise
// the fallback implementation regardless of the browser's native capabilities.
test("Native and fallback duration formatting", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { formatDuration, formatElapsedTime } = await import("./dist/index.js");
    const fields = { hours: 2, minutes: 15 };
    const options = { locale: "en-GB", timeZone: "UTC" };

    const native =
      typeof Intl.DurationFormat === "function"
        ? new Intl.DurationFormat("en-GB", { style: "long" }).format(fields)
        : null;

    const actual = formatDuration(fields, options);
    const descriptor = Object.getOwnPropertyDescriptor(Intl, "DurationFormat");
    let fallback;

    // Temporarily disable the native API to force the library's fallback implementation.
    // Restore the original property descriptor even if formatting fails.
    try {
      Object.defineProperty(Intl, "DurationFormat", { value: undefined, configurable: true });
      fallback = formatDuration(fields, options);
    } finally {
      if (descriptor) Object.defineProperty(Intl, "DurationFormat", descriptor);
      else delete Intl.DurationFormat;
    }

    // Construct the expected fallback output using native unit and list formatting,
    // preserving the browser's locale-specific pluralization and list separators.
    const expected = new Intl.ListFormat("en-GB", { type: "unit", style: "long" }).format(
      [
        [2, "hour"],
        [15, "minute"]
      ].map(([value, unit]) =>
        new Intl.NumberFormat("en-GB", { style: "unit", unit, unitDisplay: "long" }).format(value)
      )
    );

    return { native, actual, fallback, expected, elapsed: formatElapsedTime(125000, { ...options, hours: "2-digit" }) };
  });

  expect(result.actual).toBe(result.native ?? result.expected);
  expect(result.fallback).toBe(result.expected);
  expect(result.elapsed).toBe("00:02:05");
});

// Verify elapsed relative time independently of calendar-relative formatting.
// A timestamp shortly before midnight belongs to the previous calendar day,
// even when less than 24 hours have elapsed.
test("Relative time and calendar-relative day boundaries", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { formatRelativeDate, formatRelativeTime } = await import("./dist/index.js");

    // Use a fixed reference instant to make the test independent of the current time.
    const options = { locale: "en-GB", timeZone: "Europe/Berlin", now: "2026-12-03T00:10:00+01:00" };

    return {
      relative: formatRelativeTime("2026-12-03T00:05:00+01:00", options),
      native: new Intl.RelativeTimeFormat("en-GB").format(-5, "minute"),
      calendar: formatRelativeDate("2026-12-02T23:55:00+01:00", options)
    };
  });

  expect(result.relative).toBe(result.native);
  expect(result.calendar).toBe("Yesterday");
});

// Verify runtime capability detection and interoperability with native Temporal objects.
// Browsers without native Temporal support still execute the capability assertion.
test("Native Temporal interoperability when available", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const api = await import("./dist/index.js");
    const supported = typeof globalThis.Temporal?.Instant === "function";
    const capability = api.getRuntimeCapabilities().temporal;

    if (!supported) return { supported, capability };

    const options = { locale: "en-GB", timeZone: "Europe/Berlin" };
    const iso = "2026-12-03T13:30:00Z";
    const instant = Temporal.Instant.from(iso);

    // Native Temporal objects and their equivalent ISO string representations
    // must produce identical formatted output.
    return {
      supported,
      capability,
      actual: api.formatDateTime(instant, options),
      expected: api.formatDateTime(iso, options),
      plain: api.formatDate(Temporal.PlainDate.from("2026-12-03"), options),
      expectedPlain: api.formatDate("2026-12-03", options)
    };
  });

  expect(result.capability).toBe(result.supported);

  // Skip interoperability assertions only when the browser lacks native Temporal support.
  test.skip(!result.supported, "Native Temporal is not available in this browser");

  expect(result.actual).toBe(result.expected);
  expect(result.plain).toBe(result.expectedPlain);
});

// Verify that invalid calendar dates, unknown time zones, unsupported formatting options
// and incorrectly typed duration fields are rejected consistently in browser environments.
test("Invalid inputs and unsupported options are rejected", async ({ page }) => {
  const errors = await page.evaluate(async () => {
    const api = await import("./dist/index.js");

    // Collect error names inside the browser rather than transferring Error instances
    // across the browser and Playwright execution contexts.
    return [
      () => api.formatDate("2026-02-30"),
      () => api.formatUtcOffset("No/Such_Zone"),
      () => api.formatElapsedTime(0, { hours: "always" }),
      () => api.formatDuration({ seconds: "5" })
    ].map((call) => {
      try {
        call();
        return null;
      } catch (error) {
        return error.name;
      }
    });
  });

  expect(errors[0]).toBe("RangeError");
  expect(errors[1]).toBe("RangeError");
  expect(errors[2]).toBe("RangeError");
  expect(["TypeError", "RangeError"]).toContain(errors[3]);
});
