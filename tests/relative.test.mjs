/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests elapsed relative-time formatting, calendar-relative dates and friendly timestamps.
 *
 * The tests distinguish between elapsed-time calculations based on fixed-width units and
 * calendar-relative calculations based on local calendar dates in a configured time zone.
 *
 * Coverage includes automatic unit selection, rounding strategies, configurable thresholds,
 * natural-language expressions, daylight saving time transitions and friendly timestamp
 * presentation.
 *
 * Explicit reference instants, locales and time zones ensure that the tests do not depend on the
 * current time or host configuration.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatFriendlyTime,
  formatRelativeDate,
  formatRelativeTime,
} from "../dist/index.js";

const REFERENCE_INSTANT = "2026-12-03T10:00:00+01:00";

const RELATIVE_OPTIONS = {
  now: REFERENCE_INSTANT,
  locale: "en-GB",
  timeZone: "Europe/Berlin",
};

for (const [target, expected] of [
  ["2026-12-03T09:55:00+01:00", "5 minutes ago"],
  ["2026-12-03T10:05:00+01:00", "in 5 minutes"],
  ["2026-12-03T09:59:16+01:00", "44 seconds ago"],
]) {
  test(`Elapsed relative time for ${target}`, () =>
    assert.equal(formatRelativeTime(target, RELATIVE_OPTIONS), expected));
}
test("Custom automatic threshold selects minutes earlier", () =>
  assert.equal(
    formatRelativeTime("2026-12-03T09:59:16+01:00", {
      ...RELATIVE_OPTIONS,
      thresholds: { seconds: 40 },
    }),
    "1 minute ago",
  ));
for (const [rounding, magnitude] of [
  ["floor", 4],
  ["ceil", 5],
  ["round", 5],
  ["trunc", 4],
]) {
  for (const direction of [-1, 1]) {
    test(`Relative rounding ${rounding}, ${direction < 0 ? "past" : "future"}`, () => {
      assert.equal(
        formatRelativeTime(direction * 270_000, {
          ...RELATIVE_OPTIONS,
          now: 0,
          unit: "minute",
          rounding,
        }),
        new Intl.RelativeTimeFormat("en-GB").format(
          direction * magnitude,
          "minute",
        ),
      );
    });
  }
}
test("Short relative style agrees with Intl", () =>
  assert.equal(
    formatRelativeTime(-300_000, {
      ...RELATIVE_OPTIONS,
      now: 0,
      style: "short",
    }),
    new Intl.RelativeTimeFormat("en-GB", { style: "short" }).format(
      -5,
      "minute",
    ),
  ));

test("Calendar relative compares named time-zone days, not last 24 hours", () => {
  const nearMidnight = {
    ...RELATIVE_OPTIONS,
    now: "2026-12-03T00:10:00+01:00",
  };

  assert.equal(
    formatRelativeDate("2026-12-02T23:55:00+01:00", nearMidnight),
    "Yesterday",
  );

  assert.equal(
    formatRelativeDate("2026-12-03T23:55:00+01:00", nearMidnight),
    "Today",
  );

  assert.equal(formatRelativeDate("2026-12-04", nearMidnight), "Tomorrow");

  const sameDate = {
    ...RELATIVE_OPTIONS,
    now: "2026-12-03T23:30:00+01:00",
    numeric: "auto",
    unit: "day",
  };

  assert.equal(
    formatRelativeTime("2026-12-03T00:30:00+01:00", sameDate),
    "1 day ago",
  );

  assert.equal(
    formatRelativeDate("2026-10-25T00:30:00Z", {
      ...RELATIVE_OPTIONS,
      now: "2026-10-26T00:00:00+01:00",
    }),
    "Yesterday",
  );

  assert.equal(
    formatRelativeDate("2026-03-28T22:30:00Z", {
      ...RELATIVE_OPTIONS,
      now: "2026-03-29T01:30:00Z",
    }),
    "Yesterday",
  );
});

test("Friendly formatting selects local time, adjacent day, weekday, date", () => {
  assert.equal(
    formatFriendlyTime("2026-12-03T14:30:00+01:00", RELATIVE_OPTIONS),
    "14:30",
  );

  assert.equal(
    formatFriendlyTime("2026-12-02T14:30:00+01:00", RELATIVE_OPTIONS),
    "Yesterday, 14:30",
  );

  assert.equal(
    formatFriendlyTime("2026-12-04T14:30:00+01:00", RELATIVE_OPTIONS),
    "Tomorrow, 14:30",
  );

  assert.match(
    formatFriendlyTime("2026-12-01T09:15:00+01:00", RELATIVE_OPTIONS),
    /^Tuesday, 09:15/,
  );

  assert.match(
    formatFriendlyTime("2026-11-15T09:15:00+01:00", RELATIVE_OPTIONS),
    /Nov.*09:15/,
  );

  assert.match(
    formatFriendlyTime("2025-12-15T09:15:00+01:00", RELATIVE_OPTIONS),
    /2025.*09:15/,
  );

  assert.throws(
    () =>
      formatFriendlyTime(REFERENCE_INSTANT, {
        ...RELATIVE_OPTIONS,
        weekdayWindowDays: 99,
      }),
    RangeError,
  );
});

test("Day auto labels check calendar boundaries even for rounded zero", () => {
  const now = "2026-12-03T00:10:00+01:00";
  const target = "2026-12-02T23:55:00+01:00";

  const output = formatRelativeTime(target, {
    ...RELATIVE_OPTIONS,
    now,
    unit: "day",
    numeric: "auto",
  });

  assert.equal(output, new Intl.RelativeTimeFormat("en-GB").format(-0, "day"));

  assert.equal(
    formatRelativeDate(target, {
      ...RELATIVE_OPTIONS,
      now,
    }),
    "Yesterday",
  );
});

test("Near-now threshold is opt-in, symmetric and respects numeric mode", () => {
  const now = "2026-12-03T10:00:00Z";

  const opts = {
    now,
    locale: "en-GB",
    numeric: "auto",
    justNowThreshold: 5,
  };

  assert.equal(formatRelativeTime("2026-12-03T10:00:04Z", opts), "In a moment");

  assert.equal(formatRelativeTime("2026-12-03T09:59:56Z", opts), "Just now");

  assert.equal(
    formatRelativeTime("2026-12-03T09:59:55Z", opts),
    "5 seconds ago",
  );

  assert.equal(
    formatRelativeTime("2026-12-03T09:59:56Z", {
      ...opts,
      numeric: "always",
    }),
    "4 seconds ago",
  );

  assert.throws(
    () =>
      formatRelativeTime(now, {
        ...opts,
        justNowThreshold: -1,
      }),
    RangeError,
  );
});

test("Automatic thresholds must be strictly ascending even inside a near-now window", () => {
  const config = {
    ...RELATIVE_OPTIONS,
    now: 0,
    numeric: "auto",
    justNowThreshold: 5,
    thresholds: { seconds: 3000 },
  };

  assert.throws(() => formatRelativeTime(0, config), RangeError);
});

for (const seconds of [-1, 0, NaN, Infinity, 2_700, 3_000]) {
  test(`Rejects invalid automatic seconds threshold ${seconds}`, () =>
    assert.throws(
      () =>
        formatRelativeTime(0, {
          ...RELATIVE_OPTIONS,
          now: 0,
          thresholds: { seconds },
        }),
      RangeError,
    ));
}
test("Valid custom ascending thresholds select the expected unit", () =>
  assert.equal(
    formatRelativeTime(-45_000, {
      ...RELATIVE_OPTIONS,
      now: 0,
      thresholds: { seconds: 50, minutes: 40 },
    }),
    "45 seconds ago",
  ));
test("Near-now threshold is disabled when omitted, zero or using an explicit non-second unit", () => {
  const options = { ...RELATIVE_OPTIONS, now: 0, numeric: "auto" };
  const native = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });
  assert.equal(
    formatRelativeTime(-4_000, options),
    native.format(-4, "second"),
  );
  assert.equal(
    formatRelativeTime(-4_000, { ...options, justNowThreshold: 0 }),
    native.format(-4, "second"),
  );
  assert.equal(
    formatRelativeTime(5_000, { ...options, justNowThreshold: 5 }),
    native.format(5, "second"),
  );
  assert.equal(
    formatRelativeTime(-4_000, {
      ...options,
      justNowThreshold: 5,
      unit: "minute",
    }),
    native.format(-0, "minute"),
  );
});

for (const justNowThreshold of [-1, NaN, Infinity, Number.MAX_VALUE]) {
  test(`Rejects invalid near-now threshold ${justNowThreshold}`, () =>
    assert.throws(
      () =>
        formatRelativeTime(0, {
          ...RELATIVE_OPTIONS,
          now: 0,
          numeric: "auto",
          justNowThreshold,
        }),
      RangeError,
    ));
}
for (const weekdayWindowDays of [1, 1.5, 2.5, 32, 99, NaN, Infinity]) {
  test(`Rejects invalid weekday window ${weekdayWindowDays}`, () =>
    assert.throws(
      () =>
        formatFriendlyTime(REFERENCE_INSTANT, {
          ...RELATIVE_OPTIONS,
          weekdayWindowDays,
        }),
      RangeError,
    ));
}
test("Friendly weekday window uses a strict calendar-day boundary", () => {
  assert.match(
    formatFriendlyTime("2026-11-27T09:15:00+01:00", RELATIVE_OPTIONS),
    /^Friday, 09:15/,
  );
  assert.match(
    formatFriendlyTime("2026-11-26T09:15:00+01:00", RELATIVE_OPTIONS),
    /Nov.*09:15/,
  );
  assert.match(
    formatFriendlyTime("2026-12-01T09:15:00+01:00", {
      ...RELATIVE_OPTIONS,
      weekdayWindowDays: 2,
    }),
    /Dec.*09:15/,
  );
  assert.match(
    formatFriendlyTime("2026-11-03T09:15:00+01:00", {
      ...RELATIVE_OPTIONS,
      weekdayWindowDays: 31,
    }),
    /^Tuesday, 09:15/,
  );
});

for (const [unit, width] of [
  ["week", 7 * 86_400_000],
  ["month", (365.2425 / 12) * 86_400_000],
  ["year", 365.2425 * 86_400_000],
]) {
  test(`Elapsed ${unit} avoids misleading natural calendar labels`, () => {
    for (const direction of [-1, 1]) {
      assert.equal(
        formatRelativeTime(direction * width, {
          ...RELATIVE_OPTIONS,
          now: 0,
          numeric: "auto",
          unit,
        }),
        new Intl.RelativeTimeFormat("en-GB").format(direction, unit),
      );
    }
  });
}
test("Friendly timestamps include a year when crossing a calendar year outside the weekday window", () => {
  const options = {
    ...RELATIVE_OPTIONS,
    now: "2027-01-01T12:00:00+01:00",
    weekdayWindowDays: 2,
  };
  assert.equal(
    formatFriendlyTime("2026-12-31T14:30:00+01:00", options),
    "Yesterday, 14:30",
  );
  assert.match(
    formatFriendlyTime("2026-12-30T14:30:00+01:00", options),
    /2026.*14:30/,
  );
  assert.doesNotMatch(
    formatFriendlyTime("2027-01-03T14:30:00+01:00", options),
    /2027/,
  );
});
