/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Tests interoperability with the ECMAScript Temporal API.
 *
 * Three different representations are tested:
 *
 * - Structural objects that expose the required Temporal properties.
 * - Actual Temporal objects provided by the @js-temporal/polyfill package.
 * - Native Temporal objects provided by the JavaScript runtime.
 *
 * Structural interoperability ensures that the library does not require Temporal as a runtime
 * dependency. Polyfill tests provide a consistent reference implementation, while native tests
 * verify compatibility with the actual runtime implementation when available.
 *
 * Additional coverage includes calendar validation, extended Gregorian years across the BCE/CE
 * boundary, millisecond precision and configured display time zones.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDate, formatDateTime, formatDuration, formatRelativeTime, formatTime } from "../../dist/index.js";

/**
 * Creates a structural stand-in for a Temporal object without requiring a Temporal implementation.
 *
 * The Symbol.toStringTag property identifies the represented Temporal type, while the supplied
 * data provides the properties consumed by the library.
 *
 * @param {string} name - Temporal type name, such as Instant or PlainDate.
 * @param {object} data - Properties required by the represented Temporal type.
 * @returns {object} Structural representation of a Temporal object.
 */
const createTemporalLike = (name, data) => Object.assign({ [Symbol.toStringTag]: `Temporal.${name}` }, data);

/** Shared formatting options for deterministic locale and time-zone behavior. */
const DEFAULT_TEST_OPTIONS = {
  locale: "en-GB",
  timeZone: "Europe/Berlin"
};

// Verify that structural interoperability works independently of native Temporal constructors
// and without importing a polyfill.
test("Temporal instants, zoned instants, floating date/time and durations interoperate without globals", () => {
  // Instant and ZonedDateTime represent absolute points on the timeline.
  const instant = createTemporalLike("Instant", {
    epochMilliseconds: Date.parse("2026-12-03T13:30:00Z")
  });

  const zoned = createTemporalLike("ZonedDateTime", {
    epochMilliseconds: Date.parse("2026-12-03T13:30:00Z"),
    timeZoneId: "Europe/Berlin"
  });

  // Plain Temporal types represent floating calendar and wall-clock values rather than
  // absolute instants. Their fields must retain their original meaning during formatting.
  const plainDate = createTemporalLike("PlainDate", {
    year: 2026,
    month: 12,
    day: 3
  });

  const plainTime = createTemporalLike("PlainTime", {
    hour: 14,
    minute: 30,
    second: 25,
    millisecond: 0
  });

  const plainDateTime = createTemporalLike("PlainDateTime", {
    year: 2026,
    month: 12,
    day: 3,
    hour: 14,
    minute: 30,
    second: 25,
    millisecond: 0
  });

  const duration = createTemporalLike("Duration", {
    hours: 2,
    minutes: 15
  });

  assert.equal(formatDate(instant, DEFAULT_TEST_OPTIONS), "3 December 2026");
  assert.equal(formatDate(zoned, DEFAULT_TEST_OPTIONS), "3 December 2026");
  assert.equal(formatDate(plainDate, DEFAULT_TEST_OPTIONS), "3 December 2026");
  assert.equal(formatTime(plainTime, DEFAULT_TEST_OPTIONS), "14:30:25");

  assert.match(formatDateTime(plainDateTime, DEFAULT_TEST_OPTIONS), /3 December 2026.*14:30/);

  assert.equal(formatDuration(duration, DEFAULT_TEST_OPTIONS), "2 hours, 15 minutes");

  // Absolute Temporal inputs can also serve as the reference instant for relative formatting.
  assert.equal(
    formatRelativeTime(instant, {
      ...DEFAULT_TEST_OPTIONS,
      now: instant
    }),
    "in 0 seconds"
  );

  // A floating calendar date contains neither a time of day nor an absolute instant.
  // Operations requiring these values must reject it rather than invent missing information.
  assert.throws(() => formatDateTime(plainDate, DEFAULT_TEST_OPTIONS), /date with time/);

  assert.throws(
    () =>
      formatRelativeTime(plainDate, {
        ...DEFAULT_TEST_OPTIONS,
        now: instant
      }),
    TypeError
  );
});

// Unsupported calendar fields must not be interpreted as equivalent ISO calendar fields,
// because doing so could silently produce an incorrect date.
test("Non-ISO Temporal plain date calendars are never silently reinterpreted", () => {
  const customCalendar = createTemporalLike("PlainDate", {
    year: 2026,
    month: 7,
    day: 3,
    calendarId: "hebrew"
  });

  assert.throws(() => formatDate(customCalendar, DEFAULT_TEST_OPTIONS), /ISO or Gregorian/);
});

/**
 * Temporal implementations exercised by the shared interoperability tests.
 *
 * Lazy loading keeps the polyfill independent of native-only installed-package tests.
 * The polyfill is a development dependency, not a requirement for using the library.
 */
const TEMPORAL_IMPLEMENTATIONS = [
  ["polyfill", async () => (await import("@js-temporal/polyfill")).Temporal],
  ["native", async () => globalThis.Temporal]
];

// Execute identical assertions against both implementations to detect differences between
// polyfill behavior and native Temporal support.
for (const [name, loadTemporal] of TEMPORAL_IMPLEMENTATIONS) {
  test(
    `${name} Temporal interoperability`,
    {
      skip: name === "native" && typeof globalThis.Temporal?.Instant !== "function"
    },
    async () => {
      const Temporal = await loadTemporal();

      const formatOptions = DEFAULT_TEST_OPTIONS;

      const instant = Temporal.Instant.from("2026-12-03T13:30:00Z");
      const zoned = instant.toZonedDateTimeISO("Europe/Berlin");

      // Verify absolute instants and zoned date-times using the configured display time zone.
      assert.equal(formatDate(instant, formatOptions), "3 December 2026");
      assert.equal(formatTime(zoned, formatOptions), "14:30:00");

      // Verify floating calendar dates, wall-clock times and combined date-time values.
      assert.equal(formatDate(Temporal.PlainDate.from("2026-12-03"), formatOptions), "3 December 2026");
      assert.equal(formatTime(Temporal.PlainTime.from("14:30:25"), formatOptions), "14:30:25");
      assert.match(formatDateTime(Temporal.PlainDateTime.from("2026-12-03T14:30"), formatOptions), /14:30/);

      // Verify duration objects and Temporal instants used as relative time references.
      assert.match(formatDuration(Temporal.Duration.from("PT2H15M"), formatOptions), /2 hours.*15 minutes/);

      assert.equal(
        formatRelativeTime(instant, {
          ...formatOptions,
          now: instant
        }),
        "in 0 seconds"
      );
    }
  );

  // Protect extended Gregorian year handling, particularly the transition between
  // astronomical year numbering and conventional BCE/CE era-based formatting.
  test(
    `${name} Gregorian BCE and CE dates retain their extended years`,
    {
      skip: name === "native" && typeof globalThis.Temporal?.Instant !== "function"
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
          era: "short"
        }
      };

      // Include negative years, astronomical year zero, the first CE year and a modern date.
      for (const iso of ["-000001-01-01", "0000-12-31", "0001-01-01", "2026-12-03"]) {
        const date = Temporal.PlainDate.from(`${iso}[u-ca=gregory]`);

        // The library's string input grammar accepts four-digit years, while JavaScript Date
        // supports signed extended years. Use native Intl formatting as an independent reference.
        const expected = new Intl.DateTimeFormat("en-GB", {
          timeZone: "UTC",
          calendar: "gregory",
          ...formatOptions.intl
        }).format(new Date(`${iso}T12:00:00Z`));

        assert.equal(formatDate(date, formatOptions), expected, `${name}: ${iso}`);
      }
    }
  );

  // Verify that calendar validation applies to actual Temporal objects as well as structural
  // stand-ins, preventing silent reinterpretation of unsupported calendar systems.
  test(
    `${name} rejects unsupported Temporal calendars`,
    {
      skip: name === "native" && typeof globalThis.Temporal?.Instant !== "function"
    },
    async () => {
      const Temporal = await loadTemporal();

      assert.throws(
        () => formatDate(Temporal.PlainDate.from("2026-12-03[u-ca=hebrew]"), DEFAULT_TEST_OPTIONS),
        /ISO or Gregorian/
      );

      assert.throws(
        () => formatDateTime(Temporal.PlainDateTime.from("2026-12-03T14:30[u-ca=hebrew]"), DEFAULT_TEST_OPTIONS),
        /ISO or Gregorian/
      );
    }
  );

  // Temporal supports nanosecond precision, whereas the library operates at millisecond
  // precision. Verify consistent conversion without losing the supported fractional digits.
  test(
    `${name} preserves millisecond precision and configured display zone`,
    {
      skip: name === "native" && typeof globalThis.Temporal?.Instant !== "function"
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
          fractionalSecondDigits: 3
        }
      };

      // Sub-millisecond precision must not affect the formatted millisecond representation.
      assert.equal(formatTime(instant, options), formatTime("2026-12-03T13:30:00.123Z", options));

      // The configured display time zone takes precedence over the time zone associated
      // with the input ZonedDateTime. Both representations refer to the same instant.
      assert.equal(formatTime(instant.toZonedDateTimeISO("Asia/Tokyo"), options), formatTime(instant, options));

      // Floating time values must retain their wall-clock fields and millisecond precision.
      assert.equal(
        formatTime(Temporal.PlainTime.from("14:30:00.123456789"), options),
        formatTime("14:30:00.123", options)
      );
    }
  );
}
