/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Tests duration formatting, elapsed clock representations and countdowns.
 *
 * Coverage includes:
 *
 * - Normalization of numeric and structured duration inputs.
 * - Localized duration units and display styles.
 * - Elapsed clock formatting with fractional seconds.
 * - Negative durations and localized sign representation.
 * - Countdown calculations and expired deadline handling.
 * - Native Intl.DurationFormat and localized fallback behavior.
 * - Exact normalization of submillisecond duration components.
 * - Validation of duration fields and formatting options.
 *
 * Explicit locales and reference instants keep the tests independent of the current time and host
 * configuration.
 *
 * Tests that temporarily modify native APIs restore their original property descriptors to prevent
 * changes from affecting other tests.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { withTemporaryProperty } from "../helpers/properties.mjs";
import { formatCountdown, formatDuration, formatElapsedTime } from "../../dist/index.js";

const UTC_OPTIONS = {
  locale: "en-GB",
  timeZone: "UTC"
};

for (const [value, expected] of [
  [8_100_000, "2 hours, 15 minutes"],
  [{ hours: 1, minutes: 90 }, "2 hours, 30 minutes"],
  [{ weeks: 1, days: 2 }, "1 week, 2 days"],
  [0, "0 seconds"],
  [{ years: 1, months: 2 }, "1 year, 2 months"]
]) {
  test(`Formats duration ${JSON.stringify(value)}`, () => assert.equal(formatDuration(value, UTC_OPTIONS), expected));
}
for (const [value, expected] of [
  [8_100_000, "2:15:00"],
  [123_456_789, "34:17:36"],
  [-8_100_000, new Intl.NumberFormat("en-GB").format(-1).replace("1", "2:15:00")]
]) {
  test(`Formats elapsed clock ${value}`, () => assert.equal(formatElapsedTime(value, UTC_OPTIONS), expected));
}
test("Elapsed clock hour policies at zero, minute, hour and long-duration boundaries", () => {
  const cases = [
    [0, "0:00", "0:00:00", "00:00:00"],
    [5_000, "0:05", "0:00:05", "00:00:05"],
    [59_999, "0:59", "0:00:59", "00:00:59"],
    [60_000, "1:00", "0:01:00", "00:01:00"],
    [125_000, "2:05", "0:02:05", "00:02:05"],
    [3_599_999, "59:59", "0:59:59", "00:59:59"],
    [3_600_000, "1:00:00", "1:00:00", "01:00:00"],
    [5_048_000, "1:24:08", "1:24:08", "01:24:08"],
    [90_000_000, "25:00:00", "25:00:00", "25:00:00"],
    [450_645_000, "125:10:45", "125:10:45", "125:10:45"]
  ];
  for (const [value, auto, numeric, padded] of cases) {
    assert.equal(formatElapsedTime(value, UTC_OPTIONS), auto);
    for (const [hours, expected] of [
      ["auto", auto],
      ["numeric", numeric],
      ["2-digit", padded]
    ]) {
      const options = { ...UTC_OPTIONS, hours };
      assert.equal(formatElapsedTime(value, options), expected);
      assert.equal(formatElapsedTime(-value, options), value < 1_000 ? expected : `-${expected}`);
    }
  }
});

test("Elapsed clock hour policies preserve localized digits and fractional precision", () => {
  for (const [hours, before, after] of [
    ["auto", "59:59,999", "1:00:00,000"],
    ["numeric", "0:59:59,999", "1:00:00,000"],
    ["2-digit", "00:59:59,999", "01:00:00,000"]
  ]) {
    const options = { locale: "fr-FR", hours, fractionalDigits: 3 };
    assert.equal(formatElapsedTime(3_599_999, options), before);
    assert.equal(formatElapsedTime(3_600_000, options), after);
    assert.equal(formatElapsedTime(-3_599_999, options), `-${before}`);
  }
  for (const [hours, expected] of [
    ["auto", "٢:٠٥"],
    ["numeric", "٠:٠٢:٠٥"],
    ["2-digit", "٠٠:٠٢:٠٥"]
  ]) {
    const options = { locale: "ar-EG", numberingSystem: "arab", hours };
    assert.equal(formatElapsedTime({ seconds: 125 }, options), expected);
    const negative = new Intl.NumberFormat("ar-EG", { numberingSystem: "arab" })
      .formatToParts(-1)
      .map((part) => (part.type === "integer" ? expected : part.value))
      .join("");
    assert.equal(formatElapsedTime(-125_000, options), negative);
  }
});

test("Elapsed clock rejects invalid hours display policies", () => {
  for (const hours of ["always", "never", "", 2, false]) {
    assert.throws(() => formatElapsedTime(0, { ...UTC_OPTIONS, hours }), RangeError);
  }
});

test("Duration display options and unit limits", () => {
  assert.equal(formatDuration(8_100_000, { ...UTC_OPTIONS, maxUnits: 1 }), "2 hours");
  assert.equal(
    formatDuration({ hours: 2, minutes: 15, seconds: 1 }, { ...UTC_OPTIONS, maxUnits: 3, smallestUnit: "minutes" }),
    "2 hours, 15 minutes"
  );
  assert.match(formatDuration(8_100_000, { ...UTC_OPTIONS, style: "short" }), /2 hr/);
  assert.match(formatDuration(8_100_000, { ...UTC_OPTIONS, locale: "de-DE" }), /2 Stunden/);
  assert.match(formatDuration(8_100_000, { ...UTC_OPTIONS, locale: "fr-FR" }), /2\s+heures/);
});

test("Countdowns clamp expired time and accept explicit now", () => {
  const now = "2026-12-03T10:00:00Z";

  assert.equal(
    formatCountdown("2026-12-05T14:00:00Z", {
      ...UTC_OPTIONS,
      now
    }),
    "2 days, 4 hours"
  );

  assert.equal(
    formatCountdown("2026-12-02T10:00:00Z", {
      ...UTC_OPTIONS,
      now
    }),
    "0 seconds"
  );

  assert.equal(
    formatCountdown("2026-12-02T10:00:00Z", {
      ...UTC_OPTIONS,
      now,
      expired: "signed"
    }),
    "-1 day"
  );
});

test("Duration errors and nonconvertible calendar units are explicit", () => {
  assert.throws(
    () =>
      formatDuration(
        {
          hours: 1,
          minutes: -5
        },
        UTC_OPTIONS
      ),
    RangeError
  );

  assert.throws(() => formatDuration({ foo: 1 }, UTC_OPTIONS), TypeError);

  assert.throws(() => formatDuration({ days: 1.5 }, UTC_OPTIONS), RangeError);

  assert.throws(() => formatDuration(Infinity, UTC_OPTIONS), RangeError);

  assert.throws(
    () =>
      formatDuration(1_000, {
        ...UTC_OPTIONS,
        maxUnits: 0
      }),
    RangeError
  );

  assert.throws(() => formatElapsedTime({ months: 1 }, UTC_OPTIONS), RangeError);

  assert.throws(
    () =>
      formatElapsedTime(200, {
        ...UTC_OPTIONS,
        fractionalDigits: 4
      }),
    RangeError
  );
});

test("Fractional elapsed output uses the locale decimal separator", () => {
  assert.equal(
    formatElapsedTime(1_234, {
      locale: "fr-FR",
      fractionalDigits: 3
    }),
    "0:01,234"
  );

  assert.throws(() => formatDuration(0.1, UTC_OPTIONS), RangeError);
});

test("Native duration formatting agrees with Intl", { skip: typeof Intl.DurationFormat !== "function" }, () => {
  const duration = { hours: 2, minutes: 15 };
  assert.equal(
    formatDuration(duration, UTC_OPTIONS),
    new Intl.DurationFormat("en-GB", { style: "long" }).format(duration)
  );
});

test("Localized duration fallback agrees with native number and list formatters", () => {
  withTemporaryProperty(Intl, "DurationFormat", undefined, () => {
    const hourFormatter = new Intl.NumberFormat("en-GB", {
      style: "unit",
      unit: "hour",
      unitDisplay: "long"
    });
    const minuteFormatter = new Intl.NumberFormat("en-GB", {
      style: "unit",
      unit: "minute",
      unitDisplay: "long"
    });
    assert.equal(
      formatDuration({ hours: 2, minutes: 15 }, UTC_OPTIONS),
      new Intl.ListFormat("en-GB", { type: "unit", style: "long" }).format([
        hourFormatter.format(2),
        minuteFormatter.format(15)
      ])
    );
  });
});

test("Sub-millisecond normalization is exact and unit selection is validated", () => {
  const output = formatDuration(
    {
      milliseconds: 1,
      microseconds: 1,
      nanoseconds: 1
    },
    {
      ...UTC_OPTIONS,
      maxUnits: 3
    }
  );

  assert.match(output, /1 millisecond/);
  assert.match(output, /1 (microsecond|μs|µs)/);
  assert.match(output, /1 (nanosecond|ns)/);

  assert.equal(
    formatElapsedTime(
      {
        seconds: 1,
        milliseconds: 234,
        nanoseconds: 999
      },
      {
        ...UTC_OPTIONS,
        fractionalDigits: 3
      }
    ),
    "0:01.234"
  );

  assert.throws(
    () =>
      formatDuration(1_000, {
        ...UTC_OPTIONS,
        smallestUnit: "invalid"
      }),
    RangeError
  );

  assert.throws(
    () =>
      formatDuration({
        seconds: Number.MAX_SAFE_INTEGER + 1
      }),
    RangeError
  );
});

test("Non-callable native duration constructors use the localized fallback", () => {
  withTemporaryProperty(Intl, "DurationFormat", {}, () =>
    assert.equal(formatDuration({ hours: 2, minutes: 15 }, UTC_OPTIONS), "2 hours, 15 minutes")
  );
});

test("Truncating a negative elapsed duration to zero suppresses the minus sign", () => {
  assert.equal(formatElapsedTime(-1, UTC_OPTIONS), "0:00");
});

for (const [fractionalDigits, expected] of [
  [0, "0:01"],
  [1, "0:01.2"],
  [2, "0:01.23"],
  [3, "0:01.234"]
]) {
  test(`Elapsed clock truncates to ${fractionalDigits} fractional digits`, () => {
    assert.equal(formatElapsedTime(1_234, { ...UTC_OPTIONS, fractionalDigits }), expected);
    const width = 10 ** (3 - fractionalDigits);
    const zero = fractionalDigits ? `0:00.${"0".repeat(fractionalDigits)}` : "0:00";
    assert.equal(formatElapsedTime(-(width - 1), { ...UTC_OPTIONS, fractionalDigits }), zero);
    assert.equal(
      formatElapsedTime(-width, { ...UTC_OPTIONS, fractionalDigits }),
      `-${formatElapsedTime(width, { ...UTC_OPTIONS, fractionalDigits })}`
    );
    assert.equal(
      formatElapsedTime(-(width + 1), { ...UTC_OPTIONS, fractionalDigits }),
      `-${formatElapsedTime(width + 1, { ...UTC_OPTIONS, fractionalDigits })}`
    );
  });
}
for (const locale of ["ar-EG", "fa-IR"]) {
  test(`Negative elapsed clock uses localized sign affixes in ${locale}`, () => {
    const options = { ...UTC_OPTIONS, locale };
    const parts = new Intl.NumberFormat(locale).formatToParts(-1);
    const positive = formatElapsedTime(8_100_000, options);
    assert.equal(
      formatElapsedTime(-8_100_000, options),
      parts.map((part) => (part.type === "integer" ? positive : part.value)).join("")
    );
  });
}
test("Countdown boundaries and elapsed DST duration", () => {
  const now = 0;
  for (const value of [-1, 0, 1])
    assert.equal(formatCountdown(value, { ...UTC_OPTIONS, now }), formatDuration(Math.max(value, 0), UTC_OPTIONS));
  assert.equal(
    formatCountdown("2026-03-29T03:30:00+02:00", {
      ...UTC_OPTIONS,
      now: "2026-03-29T01:30:00+01:00"
    }),
    "1 hour"
  );
});

test("Elapsed clocks reject nonconvertible years", () =>
  assert.throws(() => formatElapsedTime({ years: 1 }, UTC_OPTIONS), RangeError));
test("Large durations reject overflow instead of silently losing precision", () => {
  assert.doesNotThrow(() => formatElapsedTime(Number.MAX_SAFE_INTEGER, UTC_OPTIONS));
  assert.throws(() => formatElapsedTime({ hours: Number.MAX_SAFE_INTEGER }, UTC_OPTIONS), RangeError);
  assert.throws(() => formatDuration({ weeks: Number.MAX_SAFE_INTEGER }, UTC_OPTIONS), RangeError);
});

for (const [value, options, error] of [
  [0, { maxUnits: 11 }, RangeError],
  [0, { maxUnits: 1.5 }, RangeError],
  [0, { smallestUnit: "unknown" }, RangeError],
  [NaN, {}, RangeError],
  [{ hours: 1, minutes: -1 }, {}, RangeError]
]) {
  test(`Rejects duration ${JSON.stringify(value)} with ${JSON.stringify(options)}`, () =>
    assert.throws(() => formatDuration(value, { ...UTC_OPTIONS, ...options }), error));
}
// Compare each formatting path with its native reference, rather than assuming both paths produce
// identical punctuation or even explicit digits (Arabic dual forms).
for (const locale of ["en-GB", "ar-EG", "fr-FR"]) {
  for (const style of ["long", "short", "narrow"]) {
    test(`Native and fallback duration formatting: ${locale}, ${style}`, () => {
      const options = { locale, style };
      const cases = [
        {
          value: { hours: 2, minutes: 15 },
          units: [
            ["hour", 2],
            ["minute", 15]
          ]
        },
        {
          value: { hours: -2, minutes: -15 },
          units: [
            ["hour", 2],
            ["minute", 15]
          ],
          negative: true
        },
        { value: { seconds: 0 }, units: [["second", 0]], zero: true },
        {
          value: { milliseconds: 1, microseconds: 1 },
          units: [
            ["millisecond", 1],
            ["microsecond", 1]
          ]
        }
      ];
      const native = typeof Intl.DurationFormat === "function" ? new Intl.DurationFormat(locale, { style }) : undefined;
      const list = new Intl.ListFormat(locale, { type: "unit", style });
      for (const { value, units, negative, zero } of cases) {
        const available = formatDuration(value, options);
        let expected = list.format(
          units.map(([unit, amount]) =>
            new Intl.NumberFormat(locale, {
              style: "unit",
              unit,
              unitDisplay: style
            }).format(amount)
          )
        );
        if (negative)
          expected = new Intl.NumberFormat(locale)
            .formatToParts(-1)
            .map((part) => (part.type === "integer" ? expected : part.value))
            .join("");
        assert.equal(available, native && !zero ? native.format(value) : expected, JSON.stringify(value));
        withTemporaryProperty(Intl, "DurationFormat", undefined, () => {
          assert.equal(formatDuration(value, options), expected, JSON.stringify(value));
        });
      }
    });
  }
}
