/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests Gregorian calendar calculations and localized calendar metadata.
 *
 * Coverage includes:
 *
 * - ISO calendar weeks and their associated week-years.
 * - Calendar quarters.
 * - Completed age calculations.
 * - Leap-day birthday conventions.
 * - Rejection of future birth dates.
 * - Gregorian extended year numbering across the BCE/CE boundary.
 *
 * Explicit reference instants, locales and time zones ensure that the tests are independent of the
 * current time and host configuration.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatAge, formatCalendarWeek, formatQuarter } from "../dist/index.js";
import { calendarParts } from "../dist/internal/calendar.js";
import { resolveDate } from "../dist/internal/input.js";

const BERLIN_OPTIONS = {
  locale: "en-GB",
  timeZone: "Europe/Berlin",
  hourCycle: "h23",
};

const REFERENCE_INSTANT = "2026-12-03T14:30:25+01:00";

for (const [date, expected] of [
  ["2021-01-01", "W53 2020"],
  ["2026-12-31", "W53 2026"],
  ["2018-12-31", "W1 2019"],
  ["2023-12-31", "W52 2023"],
  ["2024-01-01", "W1 2024"],
  ["2024-01-07", "W1 2024"],
  ["2024-01-08", "W2 2024"],
]) {
  test(`ISO week for ${date}`, () =>
    assert.equal(formatCalendarWeek(date, BERLIN_OPTIONS), expected));
}
for (const [date, quarter] of [
  ["01-01", 1],
  ["03-31", 1],
  ["04-01", 2],
  ["06-30", 2],
  ["07-01", 3],
  ["09-30", 3],
  ["10-01", 4],
  ["12-03", 4],
]) {
  test(`Calendar quarter for ${date}`, () =>
    assert.equal(
      formatQuarter(`2026-${date}`, BERLIN_OPTIONS),
      `Q${quarter} 2026`,
    ));
}
for (const [birth, now, expected] of [
  ["2000-12-03", REFERENCE_INSTANT, "26 years"],
  ["2000-12-04", REFERENCE_INSTANT, "25 years"],
  ["2026-12-03", REFERENCE_INSTANT, "0 years"],
  ["2025-12-03", REFERENCE_INSTANT, "1 year"],
  ["2000-02-29", "2025-02-28T12:00:00Z", "24 years"],
  ["2000-02-29", "2025-03-01T12:00:00Z", "25 years"],
  ["2000-02-29", "2024-02-28T12:00:00Z", "23 years"],
  ["2000-02-29", "2024-02-29T12:00:00Z", "24 years"],
]) {
  test(`Completed age for ${birth} at ${now}`, () =>
    assert.equal(formatAge(birth, { ...BERLIN_OPTIONS, now }), expected));
}
test("Future birthdays are rejected", () =>
  assert.throws(
    () =>
      formatAge("2099-01-01", { ...BERLIN_OPTIONS, now: REFERENCE_INSTANT }),
    RangeError,
  ));

test("Gregorian era extraction preserves extended years across BCE and CE", () => {
  for (const year of [-100, -1, 0, 1, 99, 100, 2026]) {
    const value = new Date(0);

    value.setUTCFullYear(year, 11, 31);

    assert.deepEqual(
      calendarParts(resolveDate(value), {
        timeZone: "UTC",
      }),
      {
        year,
        month: 12,
        day: 31,
      },
      `extended year ${year}`,
    );
  }
});

test("Age uses the local calendar date rather than UTC midnight", () => {
  const now = "2026-12-02T23:30:00Z";
  assert.equal(formatAge("2000-12-03", { ...BERLIN_OPTIONS, now }), "26 years");
  assert.equal(
    formatAge("2000-12-03", { ...BERLIN_OPTIONS, now, timeZone: "UTC" }),
    "25 years",
  );
});

test("Gregorian calculations are independent of display calendar", () => {
  const options = { ...BERLIN_OPTIONS, calendar: "japanese" };
  assert.equal(
    formatCalendarWeek("2026-12-03", options),
    formatCalendarWeek("2026-12-03", BERLIN_OPTIONS),
  );
  assert.equal(
    formatQuarter("2026-12-03", options),
    formatQuarter("2026-12-03", BERLIN_OPTIONS),
  );
  assert.equal(
    formatAge("2000-12-03", { ...options, now: REFERENCE_INSTANT }),
    "26 years",
  );
});

test("Gregorian era boundary preserves consecutive calendar dates", () => {
  assert.deepEqual(
    calendarParts(resolveDate("0000-12-31"), { timeZone: "UTC" }),
    { year: 0, month: 12, day: 31 },
  );
  assert.deepEqual(
    calendarParts(resolveDate("0001-01-01"), { timeZone: "UTC" }),
    { year: 1, month: 1, day: 1 },
  );
});
