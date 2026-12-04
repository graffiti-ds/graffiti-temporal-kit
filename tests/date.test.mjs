/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests localized date and time formatting using native Intl APIs.
 *
 * Coverage includes:
 *
 * - Absolute timestamps and floating calendar and clock values.
 * - Localized dates, times, date-times, months and weekdays.
 * - Date, time and date-time ranges.
 * - Native range compression and localized fallback formatting.
 * - Alternate display calendars and granular Intl options.
 * - Overnight clock ranges and chronological range validation.
 * - Protection of shared formatting options from conflicting overrides.
 *
 * Explicit locales and time zones keep most tests independent of the host environment.
 * Pattern-based assertions accommodate minor formatting differences between native Intl
 * implementations.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { withTemporaryProperty } from "./helpers.mjs";
import {
  formatDate,
  formatDateRange,
  formatDateTime,
  formatDateTimeRange,
  formatMonth,
  formatTime,
  formatTimeRange,
  formatWeekday,
} from "../dist/index.js";

const BERLIN_OPTIONS = {
  locale: "en-GB",
  timeZone: "Europe/Berlin",
  hourCycle: "h23",
};

const REFERENCE_INSTANT = "2026-12-03T14:30:25+01:00";

const nativeDateTime = (locale, timeZone, intl) =>
  new Intl.DateTimeFormat(locale, { timeZone, hourCycle: "h23", ...intl });

for (const [name, format, expected] of [
  ["date", formatDate, "3 December 2026"],
  ["time", formatTime, "14:30:25"],
  [
    "date-time",
    formatDateTime,
    nativeDateTime("en-GB", "Europe/Berlin", {
      dateStyle: "long",
      timeStyle: "short",
    }).format(new Date(REFERENCE_INSTANT)),
  ],
  ["month", formatMonth, "December 2026"],
  ["weekday", formatWeekday, "Thursday"],
]) {
  test(`Formats ${name}`, () =>
    assert.equal(format(REFERENCE_INSTANT, BERLIN_OPTIONS), expected));
}
for (const locale of ["de-DE", "fr-FR", "ar-EG"]) {
  test(`Localized date agrees with Intl: ${locale}`, () => {
    assert.equal(
      formatDate(REFERENCE_INSTANT, { ...BERLIN_OPTIONS, locale }),
      nativeDateTime(locale, "Europe/Berlin", { dateStyle: "long" }).format(
        new Date(REFERENCE_INSTANT),
      ),
    );
  });
}

test("Floating plain ISO values retain calendar and clock fields independent of time zone", () => {
  assert.equal(
    formatDate("2026-12-03", {
      ...BERLIN_OPTIONS,
      timeZone: "Pacific/Kiritimati",
    }),
    "3 December 2026",
  );

  assert.equal(
    formatTime("08:15", {
      ...BERLIN_OPTIONS,
      timeZone: "America/Los_Angeles",
    }),
    "08:15:00",
  );

  assert.match(
    formatDateTime("2026-12-03T08:15", {
      ...BERLIN_OPTIONS,
      timeZone: "Pacific/Kiritimati",
    }),
    /3 December 2026.*08:15/,
  );

  assert.throws(
    () => formatDateTime("2026-12-03", BERLIN_OPTIONS),
    /date with time/,
  );
});

test("Range compression follows Intl; explicit range ordering is validated", () => {
  assert.match(
    formatDateRange("2026-12-03", "2026-12-07", BERLIN_OPTIONS),
    /3.*7 December 2026/,
  );

  assert.match(
    formatTimeRange("08:00", "16:30", BERLIN_OPTIONS),
    /08:00.*16:30/,
  );

  assert.match(
    formatDateTimeRange("2026-12-03T08:00", "2026-12-03T16:30", BERLIN_OPTIONS),
    /3 December 2026.*08:00.*16:30/,
  );

  assert.equal(
    formatDateTimeRange("2026-12-03T08:00", "2026-12-04T16:30", BERLIN_OPTIONS),
    nativeDateTime("en-GB", "UTC", {
      dateStyle: "long",
      timeStyle: "short",
    }).formatRange(
      new Date("2026-12-03T08:00Z"),
      new Date("2026-12-04T16:30Z"),
    ),
  );

  assert.throws(
    () => formatDateRange("2026-12-04", "2026-12-03", BERLIN_OPTIONS),
    RangeError,
  );

  assert.throws(
    () => formatDateRange("2026-12-03", REFERENCE_INSTANT, BERLIN_OPTIONS),
    /both be absolute or both floating/,
  );

  assert.throws(
    () => formatDateTimeRange("2026-12-03", "2026-12-04", BERLIN_OPTIONS),
    /date with time/,
  );
});

test("Native Intl granular options and alternate display calendars", () => {
  assert.match(
    formatDate(REFERENCE_INSTANT, {
      ...BERLIN_OPTIONS,
      intl: {
        weekday: "short",
        day: "numeric",
        month: "short",
      },
    }),
    /Thu.*3 Dec/,
  );

  assert.equal(
    formatDate("2026-12-03", { ...BERLIN_OPTIONS, calendar: "japanese" }),
    nativeDateTime("en-GB", "UTC", {
      calendar: "japanese",
      dateStyle: "long",
    }).format(new Date("2026-12-03T12:00Z")),
  );

  assert.match(
    formatDateTimeRange("2026-12-03T08:00", "2026-12-03T16:30", {
      ...BERLIN_OPTIONS,
      intl: {
        hour: "2-digit",
        minute: "2-digit",
      },
    }),
    /08:00.*16:30/,
  );
});

test("Range fallback when native range method is missing", () => {
  withTemporaryProperty(
    Intl.DateTimeFormat.prototype,
    "formatRange",
    undefined,
    () => {
      assert.equal(
        formatDateRange("2026-12-03", "2026-12-07", BERLIN_OPTIONS),
        "3 December 2026 – 7 December 2026",
      );
      assert.match(
        formatDateTimeRange(
          "2026-12-03T08:00",
          "2026-12-03T16:30",
          BERLIN_OPTIONS,
        ),
        /08:00 – 16:30/,
      );
      assert.equal(
        formatDateRange("2026-12-03", "2026-12-07", {
          ...BERLIN_OPTIONS,
          translations: { en: { rangePattern: "{start} to {end}" } },
        }),
        "3 December 2026 to 7 December 2026",
      );
    },
  );
});

test("Only standalone clock times allow reversed overnight ranges", () => {
  assert.match(
    formatTimeRange("22:00", "02:00", BERLIN_OPTIONS),
    /22:00.*02:00/,
  );

  assert.throws(
    () =>
      formatTimeRange("2026-12-03T22:00", "2026-12-03T02:00", BERLIN_OPTIONS),
    RangeError,
  );
});

test("Nested Intl options cannot override shared formatting conventions", () => {
  for (const intl of [
    { timeZone: "UTC" },
    { calendar: "gregory" },
    { numberingSystem: "arab" },
    { hour12: true },
    { hourCycle: "h12" },
  ]) {
    assert.throws(
      () =>
        formatTime("14:30", {
          ...BERLIN_OPTIONS,
          intl,
        }),
      TypeError,
      Object.keys(intl)[0],
    );
  }
});

for (const style of ["short", "medium", "long", "full"]) {
  test(`Date and time style ${style}`, () => {
    const value = new Date(REFERENCE_INSTANT);
    assert.equal(
      formatDate(value, { ...BERLIN_OPTIONS, style }),
      nativeDateTime("en-GB", "Europe/Berlin", { dateStyle: style }).format(
        value,
      ),
    );
    assert.equal(
      formatTime(value, { ...BERLIN_OPTIONS, style }),
      nativeDateTime("en-GB", "Europe/Berlin", { timeStyle: style }).format(
        value,
      ),
    );
    assert.equal(
      formatDateTime(value, {
        ...BERLIN_OPTIONS,
        dateStyle: style,
        timeStyle: style,
      }),
      nativeDateTime("en-GB", "Europe/Berlin", {
        dateStyle: style,
        timeStyle: style,
      }).format(value),
    );
  });
}
for (const hourCycle of ["h11", "h12", "h23", "h24"]) {
  test(`Hour cycle ${hourCycle} at midnight and noon`, () => {
    for (const hour of ["00", "12"]) {
      const value = `2026-12-03T${hour}:00:00Z`;
      assert.equal(
        formatTime(value, { ...BERLIN_OPTIONS, timeZone: "UTC", hourCycle }),
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "UTC",
          hourCycle,
          timeStyle: "medium",
        }).format(new Date(value)),
      );
    }
  });
}
test("Granular fields take precedence over automatic style presets", () => {
  assert.equal(
    formatDate(REFERENCE_INSTANT, {
      ...BERLIN_OPTIONS,
      style: "full",
      intl: { year: "numeric" },
    }),
    "2026",
  );
});

for (const [start, end] of [
  ["2026-12-03", "2026-12-03"],
  ["2026-11-30", "2026-12-01"],
  ["2026-12-31", "2027-01-01"],
  ["2024-02-28", "2024-02-29"],
]) {
  test(`Calendar range ${start} to ${end}`, () => {
    const native = nativeDateTime("en-GB", "UTC", { dateStyle: "long" });
    assert.equal(
      formatDateRange(start, end, BERLIN_OPTIONS),
      native.formatRange(
        new Date(`${start}T12:00Z`),
        new Date(`${end}T12:00Z`),
      ),
    );
  });
}
test("Absolute date-time range across DST agrees with native Intl", () => {
  const start = "2026-03-29T00:30:00Z",
    end = "2026-03-29T01:30:00Z";
  const native = nativeDateTime("en-GB", "Europe/Berlin", {
    dateStyle: "long",
    timeStyle: "short",
  });
  assert.equal(
    formatDateTimeRange(start, end, BERLIN_OPTIONS),
    native.formatRange(new Date(start), new Date(end)),
  );
});

test("Explicit date-time overnight range preserves both endpoints", () => {
  const start = "2026-12-03T22:00",
    end = "2026-12-04T02:00";
  const native = nativeDateTime("en-GB", "UTC", {
    dateStyle: "long",
    timeStyle: "short",
  });
  assert.equal(
    formatDateTimeRange(start, end, BERLIN_OPTIONS),
    native.formatRange(new Date(`${start}Z`), new Date(`${end}Z`)),
  );
});
