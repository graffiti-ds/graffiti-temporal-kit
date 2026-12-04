/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests interoperability with the ECMAScript Temporal API.
 *
 * Three different representations are tested:
 *
 * - Structural objects that expose the required Temporal properties.
 * - Actual Temporal objects provided by the official polyfill.
 * - Native Temporal objects provided by the JavaScript runtime.
 *
 * Structural interoperability ensures that the library does not require Temporal as a runtime
 * dependency.
 *
 * Polyfill tests are mandatory, while native Temporal tests are executed only when the runtime
 * provides the Temporal API.
 *
 * Calendar validation also verifies that unsupported calendar systems are rejected and that
 * Gregorian dates retain their extended years across the BCE/CE boundary.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatDate,
  formatDateTime,
  formatDuration,
  formatRelativeTime,
  formatTime,
} from "../dist/index.js";

/** Creates a structural stand-in without requiring a Temporal implementation. */
const createTemporalLike = (name, data) =>
  Object.assign({ [Symbol.toStringTag]: `Temporal.${name}` }, data);

const DEFAULT_TEST_OPTIONS = {
  locale: "en-GB",
  timeZone: "Europe/Berlin",
};

test("Temporal instants, zoned instants, floating date/time and durations interoperate without globals", () => {
  const instant = createTemporalLike("Instant", {
    epochMilliseconds: Date.parse("2026-12-03T13:30:00Z"),
  });

  const zoned = createTemporalLike("ZonedDateTime", {
    epochMilliseconds: Date.parse("2026-12-03T13:30:00Z"),
    timeZoneId: "Europe/Berlin",
  });

  const plainDate = createTemporalLike("PlainDate", {
    year: 2026,
    month: 12,
    day: 3,
  });

  const plainTime = createTemporalLike("PlainTime", {
    hour: 14,
    minute: 30,
    second: 25,
    millisecond: 0,
  });

  const plainDateTime = createTemporalLike("PlainDateTime", {
    year: 2026,
    month: 12,
    day: 3,
    hour: 14,
    minute: 30,
    second: 25,
    millisecond: 0,
  });

  const duration = createTemporalLike("Duration", {
    hours: 2,
    minutes: 15,
  });

  assert.equal(formatDate(instant, DEFAULT_TEST_OPTIONS), "3 December 2026");
  assert.equal(formatDate(zoned, DEFAULT_TEST_OPTIONS), "3 December 2026");
  assert.equal(formatDate(plainDate, DEFAULT_TEST_OPTIONS), "3 December 2026");
  assert.equal(formatTime(plainTime, DEFAULT_TEST_OPTIONS), "14:30:25");

  assert.match(
    formatDateTime(plainDateTime, DEFAULT_TEST_OPTIONS),
    /3 December 2026.*14:30/,
  );

  assert.equal(
    formatDuration(duration, DEFAULT_TEST_OPTIONS),
    "2 hours, 15 minutes",
  );

  assert.equal(
    formatRelativeTime(instant, {
      ...DEFAULT_TEST_OPTIONS,
      now: instant,
    }),
    "in 0 seconds",
  );

  assert.throws(
    () => formatDateTime(plainDate, DEFAULT_TEST_OPTIONS),
    /date with time/,
  );

  assert.throws(
    () =>
      formatRelativeTime(plainDate, {
        ...DEFAULT_TEST_OPTIONS,
        now: instant,
      }),
    TypeError,
  );
});

test("Non-ISO Temporal plain date calendars are never silently reinterpreted", () => {
  const customCalendar = createTemporalLike("PlainDate", {
    year: 2026,
    month: 7,
    day: 3,
    calendarId: "hebrew",
  });

  assert.throws(
    () => formatDate(customCalendar, DEFAULT_TEST_OPTIONS),
    /ISO or Gregorian/,
  );
});

const TEMPORAL_IMPLEMENTATIONS = [
  ["polyfill", async () => (await import("@js-temporal/polyfill")).Temporal],
  ["native", async () => globalThis.Temporal],
];

for (const [name, loadTemporal] of TEMPORAL_IMPLEMENTATIONS) {
  test(
    `${name} Temporal interoperability`,
    {
      skip:
        name === "native" && typeof globalThis.Temporal?.Instant !== "function",
    },
    async () => {
      const Temporal = await loadTemporal();

      const formatOptions = DEFAULT_TEST_OPTIONS;

      const instant = Temporal.Instant.from("2026-12-03T13:30:00Z");

      const zoned = instant.toZonedDateTimeISO("Europe/Berlin");

      assert.equal(formatDate(instant, formatOptions), "3 December 2026");

      assert.equal(formatTime(zoned, formatOptions), "14:30:00");

      assert.equal(
        formatDate(Temporal.PlainDate.from("2026-12-03"), formatOptions),
        "3 December 2026",
      );

      assert.equal(
        formatTime(Temporal.PlainTime.from("14:30:25"), formatOptions),
        "14:30:25",
      );

      assert.match(
        formatDateTime(
          Temporal.PlainDateTime.from("2026-12-03T14:30"),
          formatOptions,
        ),
        /14:30/,
      );

      assert.match(
        formatDuration(Temporal.Duration.from("PT2H15M"), formatOptions),
        /2 hours.*15 minutes/,
      );

      assert.equal(
        formatRelativeTime(instant, {
          ...formatOptions,
          now: instant,
        }),
        "in 0 seconds",
      );
    },
  );

  test(
    `${name} Gregorian BCE and CE dates retain their extended years`,
    {
      skip:
        name === "native" && typeof globalThis.Temporal?.Instant !== "function",
    },
    async () => {
      const Temporal = await loadTemporal();

      const formatOptions = {
        locale: "en-GB",
        timeZone: "UTC",
        calendar: "gregory",
        intl: {
          year: "numeric",
          month: "long",
          day: "numeric",
          era: "short",
        },
      };

      for (const iso of [
        "-000001-01-01",
        "0000-12-31",
        "0001-01-01",
        "2026-12-03",
      ]) {
        const date = Temporal.PlainDate.from(`${iso}[u-ca=gregory]`);

        // The string input grammar accepts four-digit years; Date supports signed extended years.
        const expected = new Intl.DateTimeFormat("en-GB", {
          timeZone: "UTC",
          calendar: "gregory",
          ...formatOptions.intl,
        }).format(new Date(`${iso}T12:00:00Z`));
        assert.equal(
          formatDate(date, formatOptions),
          expected,
          `${name}: ${iso}`,
        );
      }
    },
  );
  test(
    `${name} rejects unsupported Temporal calendars`,
    {
      skip:
        name === "native" && typeof globalThis.Temporal?.Instant !== "function",
    },
    async () => {
      const Temporal = await loadTemporal();
      assert.throws(
        () =>
          formatDate(
            Temporal.PlainDate.from("2026-12-03[u-ca=hebrew]"),
            DEFAULT_TEST_OPTIONS,
          ),
        /ISO or Gregorian/,
      );
      assert.throws(
        () =>
          formatDateTime(
            Temporal.PlainDateTime.from("2026-12-03T14:30[u-ca=hebrew]"),
            DEFAULT_TEST_OPTIONS,
          ),
        /ISO or Gregorian/,
      );
    },
  );
  test(
    `${name} preserves millisecond precision and configured display zone`,
    {
      skip:
        name === "native" && typeof globalThis.Temporal?.Instant !== "function",
    },
    async () => {
      const Temporal = await loadTemporal();
      const instant = Temporal.Instant.from("2026-12-03T13:30:00.123456789Z");
      const options = {
        ...DEFAULT_TEST_OPTIONS,
        intl: {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          fractionalSecondDigits: 3,
        },
      };
      assert.equal(
        formatTime(instant, options),
        formatTime("2026-12-03T13:30:00.123Z", options),
      );
      assert.equal(
        formatTime(instant.toZonedDateTimeISO("Asia/Tokyo"), options),
        formatTime(instant, options),
      );
      assert.equal(
        formatTime(Temporal.PlainTime.from("14:30:00.123456789"), options),
        formatTime("14:30:00.123", options),
      );
    },
  );
}
