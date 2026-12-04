/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests input normalization and validation for date, time, instant and duration values.
 *
 * Coverage includes:
 *
 * - Invalid, ambiguous and out-of-range input values.
 * - Strict ISO date and time validation.
 * - Structural inputs without a Temporal dependency.
 * - JavaScript Date objects originating from different realms.
 * - Minimum and maximum supported timestamps.
 * - Absolute timestamps with explicit UTC offsets.
 * - Floating calendar dates and clock times.
 * - Fractional-second precision.
 * - Duration field validation and safe integer limits.
 *
 * Both internal normalization functions and public formatting functions are tested to verify that
 * validation rules are applied consistently throughout the library.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import {
  formatDate,
  formatDateTime,
  formatRelativeTime,
  formatTime,
} from "../dist/index.js";
import {
  toInstantMs,
  resolveDate,
  resolveTime,
  durationFields,
} from "../dist/internal/input.js";

const BERLIN_OPTIONS = {
  locale: "en-GB",
  timeZone: "Europe/Berlin",
  hourCycle: "h23",
};

const UTC_OPTIONS = {
  locale: "en-GB",
  timeZone: "UTC",
};

const MIN_DATE_TIMESTAMP = -8_640_000_000_000_000;
const MAX_DATE_TIMESTAMP = 8_640_000_000_000_000;
const MILLISECONDS_PER_MINUTE = 60_000;

for (const [description, normalize, input, error] of [
  ["NaN", toInstantMs, NaN, RangeError],
  ["Infinity", toInstantMs, Infinity, RangeError],
  ["invalid Date", toInstantMs, new Date(NaN), RangeError],
  ["invalid timestamp date", toInstantMs, "2026-02-30T12:00:00Z", RangeError],
  ["invalid leap day", resolveDate, "2025-02-29", RangeError],
  ["ambiguous date", resolveDate, "03/12/2026", TypeError],
  ["invalid hour", toInstantMs, "2026-01-01T24:00:00Z", RangeError],
  ["invalid minute", toInstantMs, "2026-01-01T23:60:00Z", RangeError],
  ["invalid offset", toInstantMs, "2026-01-01T12:00:00+24:00", RangeError],
  ["floating timestamp", toInstantMs, "2026-01-01T12:00:00", TypeError],
  [
    "fake Date",
    toInstantMs,
    { [Symbol.toStringTag]: "Date", getTime: () => 0 },
    TypeError,
  ],
]) {
  test(`Rejects ${description}`, () =>
    assert.throws(() => normalize(input), error));
}
test("Public formatting validates leap days and clock fields", () => {
  assert.equal(formatDate("2024-02-29", BERLIN_OPTIONS), "29 February 2024");
  assert.throws(() => formatDate("2025-02-29", BERLIN_OPTIONS), RangeError);
  assert.throws(() => formatTime("25:99", BERLIN_OPTIONS), RangeError);
});

test("Structural date, time and instant inputs are validated without Temporal", () => {
  const date = {
    year: 2026,
    month: 12,
    day: 3,
  };

  assert.equal(formatDate(date, UTC_OPTIONS), "3 December 2026");

  assert.equal(
    formatTime(
      {
        hour: 14,
        minute: 30,
      },
      UTC_OPTIONS,
    ),
    "14:30:00",
  );

  assert.match(
    formatDateTime(
      {
        ...date,
        hour: 14,
        minute: 30,
      },
      UTC_OPTIONS,
    ),
    /14:30/,
  );

  assert.equal(
    formatRelativeTime(
      { epochMilliseconds: 0 },
      {
        ...UTC_OPTIONS,
        now: MILLISECONDS_PER_MINUTE,
      },
    ),
    "1 minute ago",
  );

  assert.throws(
    () =>
      formatDate(
        {
          ...date,
          year: "2026",
        },
        UTC_OPTIONS,
      ),
    TypeError,
  );

  assert.throws(() => formatDateTime(date, UTC_OPTIONS), TypeError);

  assert.throws(
    () =>
      formatRelativeTime(
        {
          ...date,
          epochMilliseconds: 0,
        },
        {
          ...UTC_OPTIONS,
          now: 0,
        },
      ),
    TypeError,
  );

  assert.throws(
    () =>
      formatTime(
        {
          hour: 25,
          minute: 0,
        },
        UTC_OPTIONS,
      ),
    RangeError,
  );
});

test("Instant normalization accepts cross-realm Dates and timestamp limits", () => {
  for (const timestamp of [0, -1, MAX_DATE_TIMESTAMP, MIN_DATE_TIMESTAMP]) {
    assert.equal(toInstantMs(timestamp), timestamp);
    assert.equal(toInstantMs(new Date(timestamp)), timestamp);

    assert.equal(
      toInstantMs(runInNewContext(`new Date(${timestamp})`)),
      timestamp,
    );
  }

  assert.throws(() => toInstantMs(MAX_DATE_TIMESTAMP + 1), RangeError);
  assert.throws(() => toInstantMs(MIN_DATE_TIMESTAMP - 1), RangeError);

  assert.throws(
    () => toInstantMs(runInNewContext("new Date(NaN)")),
    RangeError,
  );

  assert.equal(toInstantMs("1970-01-01T01:00:00+01:00"), 0);

  assert.equal(toInstantMs("1970-01-01T00:00:00.123456Z"), 123);
});

test("Floating normalization preserves calendar and clock fields", () => {
  assert.equal(resolveDate("2024-02-29").ms, Date.UTC(2024, 1, 29, 12));

  assert.deepEqual(resolveTime("23:59:59.999"), {
    kind: "floating",
    ms: Date.UTC(2000, 0, 1, 23, 59, 59, 999),
  });

  assert.throws(() => resolveDate("2025-02-29"), RangeError);

  assert.throws(() => resolveTime("24:00"), RangeError);
});

test("Duration records reject null, mixed signs, unknown units and unsafe integers", () => {
  assert.equal(durationFields({ seconds: undefined }).seconds, 0);

  for (const value of [
    { seconds: null },
    { seconds: 1, minutes: -1 },
    { seconds: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.throws(() => durationFields(value), RangeError);
  }

  assert.throws(() => durationFields({ unknown: 1 }), TypeError);
});

for (const [iso, expected] of [
  ["1969-12-31T19:00:00-05:00", 0],
  ["1970-01-01T00:00:00.1Z", 100],
  ["1970-01-01T00:00:00.12Z", 120],
  ["1970-01-01T00:00:00.123456789Z", 123],
]) {
  test(`Normalizes absolute ISO value ${iso}`, () =>
    assert.equal(toInstantMs(iso), expected));
}
for (const [input, error] of [
  [{ year: 2026, month: 12 }, TypeError],
  [{ year: 2026, month: null, day: 1 }, TypeError],
  [{ year: 2026.5, month: 1, day: 1 }, TypeError],
  [{ year: 2026, month: 13, day: 1 }, RangeError],
  [{ year: 2026, month: 2, day: 30 }, RangeError],
]) {
  test(`Rejects structural date ${JSON.stringify(input)}`, () =>
    assert.throws(() => resolveDate(input), error));
}
for (const value of [NaN, Infinity, null, "1"]) {
  test(`Rejects structural instant ${String(value)}`, () =>
    assert.throws(() => toInstantMs({ epochMilliseconds: value })));
}
test("Duration records normalize omitted, empty and negative components", () => {
  assert.equal(durationFields({}).seconds, 0);
  assert.equal(durationFields({ seconds: -2, minutes: -1 }).seconds, -2);
  for (const seconds of [Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])
    assert.equal(durationFields({ seconds }).seconds, seconds);
  for (const seconds of [0.5, NaN, Infinity, -Number.MAX_SAFE_INTEGER - 1])
    assert.throws(() => durationFields({ seconds }), RangeError);
});

// The string grammar is deliberately restricted to four-digit years.
test("Extended years use Date or structural inputs instead of signed ISO strings", () => {
  const value = new Date("-000001-01-01T00:00:00Z");
  assert.equal(toInstantMs(value), value.getTime());
  assert.throws(() => toInstantMs("-000001-01-01T00:00:00Z"), TypeError);
  assert.deepEqual(
    resolveDate({ year: -1, month: 1, day: 1 }).kind,
    "floating",
  );
});
