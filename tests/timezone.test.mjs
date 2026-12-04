/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests time-zone formatting, UTC offset calculation and daylight saving time transitions.
 *
 * Covers the following behavior:
 *
 * - Localized time-zone display names.
 * - Seasonal UTC offset changes.
 * - Numeric offsets, including fractional-hour offsets.
 * - Invalid time-zone identifiers and out-of-range offsets.
 * - Clock-time formatting across daylight saving time transitions.
 * - Historical UTC offsets with second-level precision.
 *
 * Explicit reference instants and time zones keep the tests independent of the current time and the
 * host system's local time zone.
 *
 * Historical offsets are compared against native Intl results because available time-zone data may
 * vary between ICU versions.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatDate,
  formatTime,
  formatTimeZone,
  formatUtcOffset,
} from "../dist/index.js";

const BERLIN_OPTIONS = {
  locale: "en-GB",
  timeZone: "Europe/Berlin",
  hourCycle: "h23",
};

const WINTER_REFERENCE_INSTANT = "2026-12-03T14:30:25+01:00";

for (const [zone, at, expected] of [
  ["Europe/Berlin", "2026-01-15T12:00:00Z", "UTC+01:00"],
  ["Europe/Berlin", "2026-07-15T12:00:00Z", "UTC+02:00"],
  ["Asia/Kolkata", WINTER_REFERENCE_INSTANT, "UTC+05:30"],
  ["Asia/Kathmandu", WINTER_REFERENCE_INSTANT, "UTC+05:45"],
  ["Australia/Sydney", "2026-01-15T12:00:00Z", "UTC+11:00"],
  ["Australia/Sydney", "2026-07-15T12:00:00Z", "UTC+10:00"],
]) {
  test(`Named offset ${zone} at ${at}`, () =>
    assert.equal(formatUtcOffset(zone, { at }), expected));
}
for (const [minutes, expected] of [
  [0, "UTC+00:00"],
  [-270, "UTC-04:30"],
  [1440, "UTC+24:00"],
  [-1440, "UTC-24:00"],
]) {
  test(`Numeric offset ${minutes}`, () =>
    assert.equal(formatUtcOffset(minutes), expected));
}
for (const minutes of [1500, 1441, -1441, 0.5, NaN, Infinity]) {
  test(`Rejects invalid numeric offset ${minutes}`, () =>
    assert.throws(() => formatUtcOffset(minutes), RangeError));
}
test("Invalid named time zones are rejected", () => {
  assert.throws(() => formatUtcOffset("No/Such_Zone"), RangeError);
  assert.throws(
    () =>
      formatDate(WINTER_REFERENCE_INSTANT, {
        ...BERLIN_OPTIONS,
        timeZone: "invalid",
      }),
    RangeError,
  );
});

test("Localized zone names match native Intl", () => {
  const expected = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin",
    timeZoneName: "long",
  })
    .formatToParts(new Date(WINTER_REFERENCE_INSTANT))
    .find((part) => part.type === "timeZoneName").value;
  assert.equal(
    formatTimeZone("Europe/Berlin", {
      locale: "en-GB",
      at: WINTER_REFERENCE_INSTANT,
    }),
    expected,
  );
});

for (const [at, clock, offset] of [
  ["2026-03-29T00:30:00Z", "01:30:00", "UTC+01:00"],
  ["2026-03-29T00:59:59.999Z", "01:59:59", "UTC+01:00"],
  ["2026-03-29T01:00:00Z", "03:00:00", "UTC+02:00"],
  ["2026-03-29T01:30:00Z", "03:30:00", "UTC+02:00"],
  ["2026-10-25T00:30:00Z", "02:30:00", "UTC+02:00"],
  ["2026-10-25T00:59:59.999Z", "02:59:59", "UTC+02:00"],
  ["2026-10-25T01:00:00Z", "02:00:00", "UTC+01:00"],
  ["2026-10-25T01:30:00Z", "02:30:00", "UTC+01:00"],
]) {
  test(`Berlin DST boundary ${at}`, () => {
    assert.equal(formatTime(at, BERLIN_OPTIONS), clock);
    assert.equal(formatUtcOffset("Europe/Berlin", { at }), offset);
  });
}
test("Historical UTC offsets preserve seconds supplied by ICU", () => {
  const at = "1900-01-01T00:00:00Z";

  const raw = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Paris",
    timeZoneName: "longOffset",
  })
    .formatToParts(new Date(at))
    .find((p) => p.type === "timeZoneName").value;

  assert.equal(
    formatUtcOffset("Europe/Paris", { at }),
    raw === "GMT" ? "UTC+00:00" : raw.replace("GMT", "UTC"),
  );
});
