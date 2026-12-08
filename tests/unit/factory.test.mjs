/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Tests configured date and time formatters created by createDateTimeFormatter().
 *
 * Coverage includes:
 *
 * - Delegation to standalone formatting functions.
 * - Merging of stored defaults and per-call options.
 * - Time-zone resolution and override precedence.
 * - Immutability of formatter instances and stored configuration.
 * - Isolation from subsequent changes to caller-provided options.
 * - Canonicalization of translation locale identifiers.
 * - Partial translation overrides.
 *
 * Configured formatters provide a convenient way to reuse common formatting options without
 * introducing a separate formatting implementation.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createDateTimeFormatter } from "../../dist/index.js";
import * as api from "../../dist/index.js";

const BERLIN_OPTIONS = {
  locale: "en-GB",
  timeZone: "Europe/Berlin",
  hourCycle: "h23"
};

const REFERENCE_INSTANT = "2026-12-03T14:30:25+01:00";

const UTC_OPTIONS = {
  locale: "en-GB",
  timeZone: "UTC"
};

test("Configured formatter exposes immutable defaults", () => {
  const formatter = createDateTimeFormatter(BERLIN_OPTIONS);

  assert.ok(Object.isFrozen(formatter));
  assert.ok(Object.isFrozen(formatter.options));
});

test("Factory time-zone precedence: explicit, per-call, default", () => {
  const formatter = createDateTimeFormatter(UTC_OPTIONS);
  const at = 0;

  const getNativeOffsetName = (timeZone) =>
    new Intl.DateTimeFormat(UTC_OPTIONS.locale, {
      timeZone,
      timeZoneName: "longOffset",
      year: "numeric"
    })
      .formatToParts(new Date(at))
      .find((part) => part.type === "timeZoneName").value;

  assert.equal(
    formatter.timeZone(undefined, {
      at,
      timeZone: "Asia/Tokyo",
      style: "longOffset"
    }),
    getNativeOffsetName("Asia/Tokyo")
  );

  assert.equal(
    formatter.timeZone("UTC", {
      at,
      timeZone: "Asia/Tokyo",
      style: "longOffset"
    }),
    getNativeOffsetName("UTC")
  );

  assert.equal(
    formatter.timeZone(undefined, {
      at,
      style: "longOffset"
    }),
    getNativeOffsetName("UTC")
  );

  assert.equal(
    formatter.utcOffset(undefined, {
      at,
      timeZone: "Asia/Tokyo"
    }),
    "UTC+09:00"
  );

  assert.equal(
    formatter.utcOffset("UTC", {
      at,
      timeZone: "Asia/Tokyo"
    }),
    "UTC+00:00"
  );

  assert.equal(formatter.utcOffset(undefined, { at }), "UTC+00:00");
});

test("Nested formatter defaults are isolated and partial translation overrides preserve labels", () => {
  const locale = ["de-DE", "en-GB"];

  const translations = {
    "de-de": {
      yesterday: "Prior",
      today: "Current"
    }
  };

  const formatter = createDateTimeFormatter({
    locale,
    translations
  });

  locale[0] = "en-GB";
  translations["de-de"].yesterday = "Changed";

  assert.deepEqual(formatter.options.locale, ["de-DE", "en-GB"]);
  assert.ok(!Object.isFrozen(locale));
  assert.ok(!Object.isFrozen(translations));
  assert.ok(!Object.isFrozen(translations["de-de"]));
  assert.ok(Object.isFrozen(formatter.options.locale));
  assert.ok(Object.isFrozen(formatter.options.translations));
  assert.ok(Object.isFrozen(formatter.options.translations["de-DE"]));

  const now = "2026-12-03T12:00:00Z";

  assert.equal(formatter.relativeDate("2026-12-02", { now }), "Prior");

  assert.equal(
    formatter.relativeDate("2026-12-03", {
      now,
      translations: {
        "de-DE": {
          yesterday: "Override"
        }
      }
    }),
    "Current"
  );

  assert.equal(
    formatter.relativeDate("2026-12-02", {
      now,
      translations: {
        "de-DE": {
          yesterday: "Override"
        }
      }
    }),
    "Override"
  );
});

test("Configured countdown delegates to the duration formatter", () => {
  const now = "2026-12-03T10:00:00Z";

  assert.equal(
    createDateTimeFormatter(UTC_OPTIONS).countdown("2026-12-05T14:00:00Z", {
      now
    }),
    "2 days, 4 hours"
  );
});

const DELEGATION_CASES = [
  ["date", "formatDate", [REFERENCE_INSTANT]],
  ["time", "formatTime", [REFERENCE_INSTANT]],
  ["dateTime", "formatDateTime", [REFERENCE_INSTANT]],
  ["dateRange", "formatDateRange", ["2026-12-03", "2026-12-04"]],
  ["timeRange", "formatTimeRange", ["08:00", "10:00"]],
  ["dateTimeRange", "formatDateTimeRange", ["2026-12-03T08:00", "2026-12-03T10:00"]],
  ["month", "formatMonth", [REFERENCE_INSTANT]],
  ["weekday", "formatWeekday", [REFERENCE_INSTANT]],
  ["relative", "formatRelativeTime", [0], { now: 60_000 }],
  ["relativeDate", "formatRelativeDate", ["2026-12-02"], { now: REFERENCE_INSTANT }],
  ["friendly", "formatFriendlyTime", [REFERENCE_INSTANT], { now: REFERENCE_INSTANT }],
  ["nextRefreshAt", "getNextRefreshAt", [0], { now: 60_000 }],
  ["duration", "formatDuration", [8_100_000]],
  ["elapsedTime", "formatElapsedTime", [8_100_000]],
  ["elapsedTime", "formatElapsedTime", [125_000], { hours: "numeric" }],
  ["elapsedTime", "formatElapsedTime", [125_000], { hours: "2-digit" }],
  ["countdown", "formatCountdown", [8_100_000], { now: 0 }],
  ["calendarWeek", "formatCalendarWeek", ["2026-12-03"]],
  ["quarter", "formatQuarter", ["2026-12-03"]],
  ["age", "formatAge", ["2000-12-03"], { now: REFERENCE_INSTANT }],
  ["timeZone", "formatTimeZone", ["Europe/Berlin"], { at: REFERENCE_INSTANT }],
  ["utcOffset", "formatUtcOffset", ["Europe/Berlin"], { at: REFERENCE_INSTANT }]
];
for (const [method, standalone, args, overrides = {}] of DELEGATION_CASES) {
  test(`Configured ${method} agrees with ${standalone}`, () => {
    const formatter = createDateTimeFormatter(BERLIN_OPTIONS);
    assert.deepEqual(
      formatter[method](...args, overrides),
      api[standalone](...args, { ...BERLIN_OPTIONS, ...overrides })
    );
  });
}
test("Default formatter construction uses library defaults", () => {
  const formatter = createDateTimeFormatter();
  assert.equal(formatter.date(REFERENCE_INSTANT), api.formatDate(REFERENCE_INSTANT));
  assert.equal(formatter.elapsedTime(125_000), "2:05");
  assert.equal(formatter.elapsedTime(125_000, { hours: "numeric" }), "0:02:05");
  assert.equal(formatter.elapsedTime(125_000, { hours: "2-digit" }), "00:02:05");
  assert.equal(formatter.elapsedTime(125_000), "2:05");
  assert.equal(formatter.utcOffset(undefined, { at: 0 }), "UTC+00:00");
  assert.equal(formatter.calendarWeek("2021-01-01"), "W53 2020");
});

test("Per-call overrides do not change defaults or other formatters", () => {
  const formatter = createDateTimeFormatter(BERLIN_OPTIONS);
  const other = createDateTimeFormatter({ ...BERLIN_OPTIONS, locale: "de-DE" });
  const original = formatter.date(REFERENCE_INSTANT);
  for (const override of [
    { locale: "de-DE" },
    { timeZone: "Asia/Tokyo" },
    { calendar: "japanese" },
    { numberingSystem: "arab" },
    { hourCycle: "h12" }
  ]) {
    assert.equal(
      formatter.dateTime(REFERENCE_INSTANT, override),
      api.formatDateTime(REFERENCE_INSTANT, { ...BERLIN_OPTIONS, ...override })
    );
    assert.equal(formatter.date(REFERENCE_INSTANT), original);
  }
  assert.equal(
    other.date(REFERENCE_INSTANT),
    api.formatDate(REFERENCE_INSTANT, { ...BERLIN_OPTIONS, locale: "de-DE" })
  );
});

test("Translation overrides remain local to the call and merge canonical locale keys", () => {
  const formatter = createDateTimeFormatter({
    ...UTC_OPTIONS,
    translations: {
      "en-gb": { yesterday: "Prior" },
      "en-GB": { today: "Current" }
    }
  });
  const now = "2026-12-03T12:00Z";
  assert.equal(
    formatter.relativeDate("2026-12-02", {
      now,
      translations: { "en-GB": { yesterday: "Override" } }
    }),
    "Override"
  );
  assert.equal(formatter.relativeDate("2026-12-02", { now }), "Prior");
  assert.equal(formatter.relativeDate("2026-12-03", { now }), "Current");
  assert.equal(formatter.relativeDate("2026-12-04", { now }), "Tomorrow");
  assert.equal(
    formatter.relativeDate("2026-12-02", {
      now,
      locale: "de-DE",
      translations: { de: { yesterday: "Neu" } }
    }),
    "Neu"
  );
});
