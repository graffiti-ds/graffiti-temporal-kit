/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Provides internal utilities for validating and normalizing date, time, timestamp and duration
 * inputs.
 *
 * The library distinguishes between two categories of date-time values:
 *
 * - Absolute values represent a specific point on the timeline. Their displayed date and time
 *   depend on the configured time zone.
 *
 * - Floating values represent calendar dates or local clock times without an associated time zone.
 *   Their calendar and clock fields remain unchanged when formatting.
 *
 * Native JavaScript Date objects, ISO strings, numeric timestamps, native Temporal objects,
 * polyfilled Temporal objects and compatible structural objects are converted into consistent
 * internal representations.
 *
 * No Temporal runtime or global polyfill is required.
 */

import type {
  DateInput,
  DateTimeInput,
  DurationFields,
  DurationInput,
  InstantInput,
  TimeInput,
} from "../types.js";

import { MILLISECONDS_PER_DAY } from "./constants.js";

/*
 * Supported ISO input formats
 *
 * These patterns distinguish calendar dates, clock times, local date-times and absolute timestamps
 * before their individual fields are validated.
 *
 * Calendar date: 2026-12-03 Clock time: 14:30:25.123 Local date-time: 2026-12-03T14:30:25 Absolute
 * timestamp: 2026-12-03T14:30:25Z Absolute timestamp: 2026-12-03T14:30:25+01:00
 *
 * Fractional seconds may contain up to nine digits, but date-time values are normalized to
 * millisecond precision.
 *
 * An absolute timestamp must contain an explicit UTC designator or numeric time-zone offset. Local
 * date-times are never silently interpreted using the host system's time zone.
 */

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;
const ISO_PLAIN_DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;
const ISO_INSTANT_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/i;

/**
 * Represents the individual fields of a Gregorian calendar date.
 */
export interface CalendarParts {
  /** Calendar year. */
  year: number;

  /** Month of the year, from 1 to 12. */
  month: number;

  /** Day of the month, within the valid range for that month. */
  day: number;
}

/**
 * Represents the individual fields of a clock time.
 */
export interface TimeParts {
  /** Hour of the day, from 0 to 23. */
  hour: number;

  /** Minute of the hour, from 0 to 59. */
  minute: number;

  /** Second of the minute, from 0 to 59. */
  second: number;

  /** Fractional part of a second, from 0 to 999 milliseconds. */
  millisecond: number;
}

/**
 * Represents a normalized date or time value.
 *
 * Absolute values store their actual Unix timestamp in milliseconds.
 *
 * Floating values use a synthetic UTC timestamp to preserve their calendar and clock fields. This
 * internal timestamp is only a representation for formatting and must not be interpreted as an
 * actual point on the timeline.
 */
export interface ResolvedValue {
  /** Timestamp or synthetic UTC representation in milliseconds. */
  ms: number;

  /** Indicates whether the value is absolute or floating. */
  kind: "instant" | "floating";
}

/**
 * Validates a Gregorian calendar date.
 *
 * JavaScript Date automatically adjusts overflowing calendar fields. For example, February 30 would
 * normally become a date in March.
 *
 * To detect invalid dates, create a UTC date and compare its resulting calendar fields against the
 * original input.
 *
 * This also handles leap years and different month lengths.
 *
 * @param year - Calendar year.
 * @param month - Month of the year, from 1 to 12.
 * @param day - Day of the month.
 * @throws {RangeError} If the fields do not represent a valid date.
 */
function validDate(year: number, month: number, day: number): void {
  const d = utcMs(year, month, day);
  const verify = new Date(d);

  if (
    verify.getUTCFullYear() !== year ||
    verify.getUTCMonth() + 1 !== month ||
    verify.getUTCDate() !== day
  ) {
    throw new RangeError("Invalid ISO calendar date");
  }
}

/**
 * Validates the hour, minute and second fields of a clock time.
 *
 * All fields must be integers within their normal clock ranges. Overflowing values, 24:00 and
 * leap-second notation are not accepted.
 *
 * @param hour - Hour of the day, from 0 to 23.
 * @param minute - Minute of the hour, from 0 to 59.
 * @param second - Second of the minute, from 0 to 59.
 * @throws {RangeError} If any field is invalid.
 */
function validTime(hour: number, minute: number, second: number): void {
  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59 ||
    !Number.isInteger(second) ||
    second < 0 ||
    second > 59
  ) {
    throw new RangeError("Invalid time of day");
  }
}

/**
 * Creates a UTC timestamp from individual calendar and clock fields.
 *
 * Uses UTC setters rather than the multi-argument Date constructor to avoid the host system's local
 * time zone.
 *
 * Setting the full year explicitly also avoids JavaScript's special treatment of years from 0
 * through 99, which Date.UTC would otherwise interpret as years from 1900 through 1999.
 *
 * This helper does not validate the supplied fields. Callers must validate them separately when
 * processing external input.
 *
 * @param year - Calendar year.
 * @param month - Month of the year, from 1 to 12.
 * @param day - Day of the month.
 * @param hour - Hour of the day. Defaults to 0.
 * @param minute - Minute of the hour. Defaults to 0.
 * @param second - Second of the minute. Defaults to 0.
 * @param millisecond - Fractional second in milliseconds. Defaults to 0.
 * @returns Unix timestamp in milliseconds.
 */
export function utcMs(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0,
): number {
  const d = new Date(0);

  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, second, millisecond);

  return d.getTime();
}

/**
 * Extracts calendar fields from a matched ISO date or date-time string.
 *
 * Converts the captured string values to numbers and validates that they represent an existing
 * Gregorian calendar date.
 *
 * @param match - Regular expression match containing year, month and day.
 * @returns The validated calendar fields.
 * @throws {RangeError} If the captured date is invalid.
 */
function dateParts(match: RegExpMatchArray): CalendarParts {
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  validDate(year, month, day);

  return { year, month, day };
}

/**
 * Extracts and validates clock fields from a matched ISO time string.
 *
 * Seconds and fractional seconds are optional and default to zero.
 *
 * Fractional seconds are converted to milliseconds by padding shorter values and truncating longer
 * values without rounding.
 *
 * For example:
 *
 * - .1 becomes 100 milliseconds.
 * - .12 becomes 120 milliseconds.
 * - .123456789 becomes 123 milliseconds.
 *
 * @param h - Captured hour.
 * @param m - Captured minute.
 * @param s - Optional captured second.
 * @param f - Optional captured fractional second.
 * @returns Validated clock fields with millisecond precision.
 * @throws {RangeError} If any clock field is invalid.
 */
function clockParts(h: string, m: string, s?: string, f?: string): TimeParts {
  const hour = Number(h);
  const minute = Number(m);
  const second = s === undefined ? 0 : Number(s);

  validTime(hour, minute, second);

  return {
    hour,
    minute,
    second,
    millisecond: Number((f ?? "").padEnd(3, "0").slice(0, 3)),
  };
}

/**
 * Identifies a Temporal object using its object string tag.
 *
 * Native Temporal and compatible polyfill implementations expose recognizable tags such as:
 *
 * - Temporal.Instant
 * - Temporal.ZonedDateTime
 * - Temporal.PlainDate
 * - Temporal.PlainTime
 * - Temporal.PlainDateTime
 * - Temporal.Duration
 *
 * Using the string tag avoids depending on a particular Temporal constructor or a globally
 * installed Temporal implementation.
 *
 * The tag identifies the reported object type but does not validate its fields or prove that it is
 * a genuine Temporal instance.
 *
 * @param value - Object to inspect.
 * @returns The reported Temporal type name, or an empty string if the object does not expose
 * a recognized Temporal-style tag.
 */
export function temporalTag(value: unknown): string {
  if (typeof value !== "object" || value === null) {
    return "";
  }

  const tag = Object.prototype.toString.call(value);

  if (tag.startsWith("[object Temporal.") && tag.endsWith("]")) {
    return tag.slice(8, -1);
  }

  return "";
}

/**
 * Determines the input category of a Temporal or structurally compatible object.
 *
 * Prefer the Temporal string tag when available. Otherwise, inspect the object's properties to
 * recognize compatible plain objects.
 *
 * For example:
 *
 * - { epochMilliseconds: 0 } represents an instant.
 * - { year: 2026, month: 12, day: 3 } represents a plain date.
 * - { hour: 14, minute: 30 } represents a plain time.
 * - Combined date and time fields represent a plain date-time.
 *
 * An object containing both an absolute timestamp and floating calendar or clock fields is
 * considered ambiguous and is rejected.
 *
 * Classification does not validate the field values. Validation is performed when the input is
 * subsequently normalized.
 *
 * @param value - Input to classify.
 * @returns A Temporal-style type name, or an empty string when the input cannot be classified.
 * @throws {TypeError} If an untagged object combines incompatible absolute and floating
 * representations.
 */
function inputKind(value: unknown): string {
  const tag = temporalTag(value);

  if (tag) {
    return tag;
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "";
  }

  const fields = temporalFields(value);

  const hasDate = ["year", "month", "day"].some((key) => key in fields);
  const hasTime = ["hour", "minute", "second", "millisecond"].some(
    (key) => key in fields,
  );

  /*
   * Absolute timestamps
   *
   * An epoch timestamp identifies an absolute point in time. A time-zone identifier distinguishes a
   * zoned date-time from an ordinary instant.
   */

  if ("epochMilliseconds" in fields) {
    if (hasDate || hasTime) {
      throw new TypeError("Ambiguous structural timestamp");
    }

    return "timeZoneId" in fields
      ? "Temporal.ZonedDateTime"
      : "Temporal.Instant";
  }

  /*
   * Floating calendar and clock values
   *
   * Determine the category from the presence of date and time fields. Missing required fields are
   * detected during subsequent validation.
   */

  if (hasDate) {
    return hasTime ? "Temporal.PlainDateTime" : "Temporal.PlainDate";
  }

  if (hasTime) {
    return "Temporal.PlainTime";
  }

  return "";
}

/**
 * Validates a Unix timestamp expressed in milliseconds.
 *
 * The timestamp must be a finite integer within the range supported by JavaScript Date.
 *
 * Fractional milliseconds, NaN, infinity and out-of-range timestamps are rejected instead of being
 * silently truncated or normalized.
 *
 * @param value - Timestamp to validate.
 * @returns The original timestamp if valid.
 * @throws {RangeError} If the timestamp is invalid.
 */
function finiteMilliseconds(value: number): number {
  if (
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    !Number.isFinite(new Date(value).getTime())
  ) {
    throw new RangeError(
      "Timestamp must be a finite number of milliseconds within the Date range",
    );
  }

  return value;
}

/**
 * Exposes a Temporal-compatible object as a record of named fields.
 *
 * This helper allows internal code to access properties without importing Temporal-specific type
 * definitions.
 *
 * It performs a TypeScript type assertion only. It does not validate the object or convert its
 * values.
 *
 * @param value - Object containing Temporal-compatible fields.
 * @returns The object represented as a string-keyed record.
 */
function temporalFields(value: unknown): { [name: string]: unknown } {
  return value as Record<string, unknown>;
}

/**
 * Extracts calendar fields from a Temporal plain date or plain date-time.
 *
 * Only ISO 8601 and Gregorian calendar identifiers are accepted for floating Temporal values. Other
 * calendar systems are rejected because their fields cannot safely be interpreted as Gregorian
 * dates.
 *
 * Objects without an explicit calendar identifier are treated as containing ISO/Gregorian calendar
 * fields.
 *
 * @param value - Temporal-compatible object containing calendar fields.
 * @returns The validated calendar year, month and day.
 * @throws {TypeError} If any required calendar field is not an integer.
 * @throws {RangeError} If the calendar is unsupported or the date is invalid.
 */
function temporalDate(value: unknown): CalendarParts {
  const fields = temporalFields(value);

  if (
    fields.calendarId !== undefined &&
    fields.calendarId !== "iso8601" &&
    fields.calendarId !== "gregory"
  ) {
    throw new RangeError(
      "Temporal plain values must use the ISO or Gregorian calendar",
    );
  }

  const year = fields.year as number,
    month = fields.month as number,
    day = fields.day as number;

  if (![year, month, day].every(Number.isInteger)) {
    throw new TypeError("Invalid Temporal calendar fields");
  }

  // Temporal's Gregorian year is an extended year (1 BCE = 0).
  // Era fields, if present, must agree with that year rather than replace it.
  if (
    fields.calendarId === "gregory" &&
    (fields.era !== undefined || fields.eraYear !== undefined)
  ) {
    // Recognize legacy era identifiers exposed by older Temporal implementations.
    const era =
      fields.era === "gregory" || fields.era === "ad"
        ? "ce"
        : fields.era === "gregory-inverse" || fields.era === "bc"
          ? "bce"
          : fields.era;
    const eraYear = fields.eraYear;
    if (
      (era !== "ce" && era !== "bce") ||
      typeof eraYear !== "number" ||
      !Number.isSafeInteger(eraYear) ||
      eraYear < 1 ||
      year !== (era === "bce" ? 1 - eraYear : eraYear)
    ) {
      throw new RangeError(
        "Gregorian era fields must agree with the extended year",
      );
    }
  }
  validDate(year, month, day);

  return { year, month, day };
}

/**
 * Extracts clock fields from a Temporal plain time or plain date-time.
 *
 * Hours and minutes are required. Seconds and milliseconds are optional and default to zero.
 *
 * Microsecond and nanosecond fields are not included because date-time formatting uses JavaScript
 * Date with millisecond precision.
 *
 * @param value - Temporal-compatible object containing clock fields.
 * @returns Validated clock fields.
 * @throws {RangeError} If any clock field is invalid.
 */
function temporalTime(value: unknown): TimeParts {
  const fields = temporalFields(value);

  const hour = fields.hour as number,
    minute = fields.minute as number;

  const second = (fields.second === undefined ? 0 : fields.second) as number,
    millisecond = (
      fields.millisecond === undefined ? 0 : fields.millisecond
    ) as number;

  validTime(hour, minute, second);

  if (!Number.isInteger(millisecond) || millisecond < 0 || millisecond > 999) {
    throw new RangeError("Invalid Temporal millisecond");
  }

  return { hour, minute, second, millisecond };
}

/**
 * Converts an absolute date-time input into a Unix timestamp.
 *
 * Supported inputs include:
 *
 * - JavaScript Date objects.
 * - Numeric Unix timestamps in milliseconds.
 * - ISO date-time strings containing Z or an explicit numeric offset.
 * - Native or polyfilled Temporal.Instant objects.
 * - Native or polyfilled Temporal.ZonedDateTime objects.
 * - Compatible structural timestamp objects.
 *
 * Calendar dates and local date-times without an explicit offset are rejected because they do not
 * identify a unique point on the timeline.
 *
 * @param input - Absolute date-time representation.
 * @returns A validated Unix timestamp in milliseconds.
 * @throws {TypeError} If the input representation is unsupported or ambiguous.
 * @throws {RangeError} If the date, time, offset or timestamp is invalid.
 */
export function toInstantMs(input: InstantInput): number {
  /*
   * Native JavaScript timestamps
   *
   * Date objects and numeric timestamps already represent absolute points on the timeline. Only
   * timestamp validation is required.
   */

  if (typeof input === "object" && input !== null) {
    // The intrinsic checks the Date internal slot, including across realms.
    // Do not trust a string tag or an overridden getTime method.
    let timestamp: number | undefined;
    try {
      timestamp = Date.prototype.getTime.call(input);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    if (timestamp !== undefined) return finiteMilliseconds(timestamp);
  }

  if (typeof input === "number") {
    return finiteMilliseconds(input);
  }

  /*
   * Absolute ISO timestamps
   *
   * Require an explicit UTC designator or numeric offset before allowing JavaScript Date to parse
   * the string.
   *
   * Validate calendar and clock fields separately to prevent the parser from silently normalizing
   * invalid values.
   */

  if (typeof input === "string") {
    const m = ISO_INSTANT_PATTERN.exec(input);

    if (!m) {
      throw new TypeError(
        "An absolute ISO timestamp with Z or a numeric offset is required",
      );
    }

    dateParts(m);

    clockParts(m[4]!, m[5]!, m[6], m[7]);

    /*
     * Validate the numeric offset separately. UTC designators do not require additional validation.
     */

    const offset = m[8]!;

    if (offset !== "Z" && offset !== "z") {
      const oh = Number(offset.slice(1, 3)),
        om = Number(offset.slice(4, 6));

      if (oh > 23 || om > 59) {
        throw new RangeError("Invalid ISO time-zone offset");
      }
    }

    /*
     * Calendar fields have already been validated. Date.parse now resolves the complete timestamp,
     * including its numeric offset.
     */

    return finiteMilliseconds(Date.parse(input));
  }

  /*
   * Temporal-compatible timestamps
   *
   * Instant and ZonedDateTime objects expose their absolute position on the timeline through
   * epochMilliseconds.
   */

  const kind = inputKind(input);

  if (kind === "Temporal.Instant" || kind === "Temporal.ZonedDateTime") {
    return finiteMilliseconds(
      temporalFields(input).epochMilliseconds as number,
    );
  }

  throw new TypeError(
    "Expected Date, Unix milliseconds, offset ISO timestamp, Temporal.Instant or Temporal.ZonedDateTime",
  );
}

/**
 * Normalizes an input for date formatting.
 *
 * Accepts both absolute timestamps and floating calendar values.
 *
 * Floating dates are stored internally as synthetic UTC timestamps at noon. Floating date-times
 * retain their supplied clock fields. Neither representation implies an actual time-zone
 * assignment.
 *
 * Absolute timestamps retain their original point on the timeline and are converted to the
 * configured time zone during formatting.
 *
 * @param input - Absolute or floating date representation.
 * @returns A normalized date-time value.
 * @throws {TypeError} If the input representation is unsupported.
 * @throws {RangeError} If the date or time fields are invalid.
 */
export function resolveDate(input: DateInput): ResolvedValue {
  /*
   * Floating ISO strings
   *
   * Recognize plain dates and local date-times before attempting to interpret the input as an
   * absolute timestamp.
   */

  if (typeof input === "string") {
    const date = ISO_DATE_PATTERN.exec(input);

    if (date) {
      const p = dateParts(date);

      return {
        ms: utcMs(p.year, p.month, p.day, 12),
        kind: "floating",
      };
    }

    const dt = ISO_PLAIN_DATE_TIME_PATTERN.exec(input);

    if (dt) {
      const d = dateParts(dt),
        t = clockParts(dt[4]!, dt[5]!, dt[6], dt[7]);

      return {
        ms: utcMs(
          d.year,
          d.month,
          d.day,
          t.hour,
          t.minute,
          t.second,
          t.millisecond,
        ),
        kind: "floating",
      };
    }
  }

  /*
   * Floating Temporal-compatible objects
   *
   * Extract their calendar fields and preserve the clock fields when the input also contains a
   * time.
   */

  const tag = inputKind(input);

  if (tag === "Temporal.PlainDate" || tag === "Temporal.PlainDateTime") {
    const d = temporalDate(input);

    const t =
      tag === "Temporal.PlainDateTime"
        ? temporalTime(input)
        : { hour: 12, minute: 0, second: 0, millisecond: 0 };

    return {
      ms: utcMs(
        d.year,
        d.month,
        d.day,
        t.hour,
        t.minute,
        t.second,
        t.millisecond,
      ),
      kind: "floating",
    };
  }

  /*
   * All remaining supported inputs must represent absolute timestamps.
   */

  return {
    ms: toInstantMs(input as InstantInput),
    kind: "instant",
  };
}

/**
 * Normalizes an input for combined date and time formatting.
 *
 * Unlike resolveDate, this function requires the input to contain both calendar and clock
 * information.
 *
 * A plain calendar date is rejected rather than inventing a time of day that was not supplied by
 * the caller.
 *
 * @param input - Absolute or floating date-time representation.
 * @returns A normalized date-time value.
 * @throws {TypeError} If the input contains only a calendar date or uses another unsupported
 * representation.
 * @throws {RangeError} If any date-time field is invalid.
 */
export function resolveDateTime(input: DateTimeInput): ResolvedValue {
  if (
    (typeof input === "string" && ISO_DATE_PATTERN.test(input)) ||
    inputKind(input) === "Temporal.PlainDate"
  ) {
    throw new TypeError(
      "Date-time formatting requires a date with time; use formatDate for a plain date",
    );
  }

  return resolveDate(input);
}

/**
 * Normalizes an input for clock-time formatting.
 *
 * Supports standalone clock times, floating date-times and absolute timestamps.
 *
 * Standalone clock times are stored internally using January 1, 2000 as a synthetic reference date.
 * This date has no semantic meaning and exists only to provide a complete JavaScript Date
 * representation.
 *
 * Floating date-times preserve their calendar and clock fields. Absolute timestamps are converted
 * to the configured time zone during formatting.
 *
 * @param input - Absolute or floating time representation.
 * @returns A normalized date-time value.
 * @throws {TypeError} If the input representation is unsupported.
 * @throws {RangeError} If the date or clock fields are invalid.
 */
export function resolveTime(input: TimeInput): ResolvedValue {
  /*
   * Floating ISO strings
   *
   * Recognize standalone times and local date-times without assigning the host system's time zone.
   */

  if (typeof input === "string") {
    const t = ISO_TIME_PATTERN.exec(input);

    if (t) {
      const p = clockParts(t[1]!, t[2]!, t[3], t[4]);

      return {
        ms: utcMs(2000, 1, 1, p.hour, p.minute, p.second, p.millisecond),
        kind: "floating",
      };
    }

    const dt = ISO_PLAIN_DATE_TIME_PATTERN.exec(input);

    if (dt) {
      const d = dateParts(dt),
        p = clockParts(dt[4]!, dt[5]!, dt[6], dt[7]);

      return {
        ms: utcMs(
          d.year,
          d.month,
          d.day,
          p.hour,
          p.minute,
          p.second,
          p.millisecond,
        ),
        kind: "floating",
      };
    }
  }

  /*
   * Floating Temporal-compatible objects
   *
   * Standalone times receive the synthetic reference date. Plain date-times reuse the existing date
   * normalization logic.
   */

  const tag = inputKind(input);

  if (tag === "Temporal.PlainTime") {
    const t = temporalTime(input);

    return {
      ms: utcMs(2000, 1, 1, t.hour, t.minute, t.second, t.millisecond),
      kind: "floating",
    };
  }

  if (tag === "Temporal.PlainDateTime") {
    return resolveDate(input as DateInput);
  }

  /*
   * All remaining supported inputs must represent absolute timestamps.
   */

  return {
    ms: toInstantMs(input as InstantInput),
    kind: "instant",
  };
}

/**
 * Converts a Gregorian calendar date into a sequential day number.
 *
 * January 1, 1970 corresponds to day zero. Earlier dates have negative day numbers and later dates
 * have positive day numbers.
 *
 * Using UTC calendar dates makes it possible to compare calendar days independently of local time
 * zones and daylight saving time.
 *
 * The supplied calendar fields are expected to be valid.
 *
 * @param parts - Gregorian calendar year, month and day.
 * @returns Number of calendar days relative to January 1, 1970.
 */
export const dateDayIndex = (parts: CalendarParts): number =>
  Math.floor(utcMs(parts.year, parts.month, parts.day) / MILLISECONDS_PER_DAY);

/**
 * Supported duration fields, ordered from the largest to the smallest unit.
 *
 * Calendar units such as years and months are kept separate from smaller time units because their
 * lengths depend on calendar context.
 *
 * Microseconds and nanoseconds are retained for duration formatting, even though absolute date-time
 * values use millisecond precision.
 */
export const durationKeys = [
  "years",
  "months",
  "weeks",
  "days",
  "hours",
  "minutes",
  "seconds",
  "milliseconds",
  "microseconds",
  "nanoseconds",
] as const;

/**
 * Normalizes a duration into a complete record of integer fields.
 *
 * Supported inputs include:
 *
 * - Numeric durations expressed in milliseconds.
 * - Objects containing individual duration fields.
 * - Native or polyfilled Temporal.Duration objects.
 *
 * Missing fields default to zero. All supplied nonzero fields must have the same sign, so a
 * duration is consistently positive or negative.
 *
 * Every field must be a safe integer. Fractional, infinite and otherwise invalid numeric values are
 * rejected.
 *
 * This function validates the duration representation but does not balance or convert its units.
 * For example, 90 minutes remain 90 minutes until processed by the duration formatter.
 *
 * @param input - Numeric duration, duration record or Temporal.Duration.
 * @returns A complete duration record containing every supported unit.
 * @throws {TypeError} If the input representation is unsupported or contains unknown duration
 * fields.
 * @throws {RangeError} If any field is not a safe integer or theduration contains conflicting
 * signs.
 */
export function durationFields(input: DurationInput): Required<DurationFields> {
  /*
   * Initialize every supported unit to zero so that subsequent formatting operations can work with
   * a consistent record.
   */

  const fields: Required<DurationFields> = {
    years: 0,
    months: 0,
    weeks: 0,
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    milliseconds: 0,
    microseconds: 0,
    nanoseconds: 0,
  };

  /*
   * Numeric durations
   *
   * A numeric duration always represents milliseconds. No calendar units are inferred because their
   * lengths depend on calendar context.
   */

  if (typeof input === "number") {
    if (!Number.isSafeInteger(input)) {
      throw new RangeError(
        "Numeric duration must be safe integer milliseconds",
      );
    }

    fields.milliseconds = input;

    return fields;
  }

  /*
   * Object validation
   *
   * Accept duration records and Temporal.Duration objects. Reject arrays, null, primitive values
   * and other Temporal types.
   */

  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError(
      "Expected milliseconds, duration record or Temporal.Duration",
    );
  }

  const tag = temporalTag(input);

  if (tag && tag !== "Temporal.Duration") {
    throw new TypeError(
      "Expected a Temporal.Duration, not another Temporal object",
    );
  }

  const source = input as Record<string, unknown>;

  /*
   * Unknown duration fields
   *
   * Reject unrecognized properties in untagged duration records to prevent misspelled field names
   * from being silently ignored.
   *
   * Tagged Temporal.Duration objects are read through their supported duration properties instead.
   */

  if (
    !tag &&
    Object.keys(source).some(
      (key) => !durationKeys.includes(key as (typeof durationKeys)[number]),
    )
  ) {
    throw new TypeError("Unknown duration field");
  }

  /*
   * Field normalization
   *
   * Read each supported duration unit and substitute zero for missing or undefined values.
   *
   * Validate each resulting value as a safe integer before storing it.
   */

  for (const key of durationKeys) {
    const field = source[key];
    const value = field === undefined ? 0 : field;

    if (typeof value !== "number" || !Number.isSafeInteger(value)) {
      throw new RangeError(`Duration ${key} must be a safe integer`);
    }

    fields[key] = value;
  }

  /*
   * Sign validation
   *
   * Ignore zero-valued fields and collect the signs of all remaining duration components.
   *
   * A duration must not combine positive and negative fields. For example, one hour and minus 30
   * minutes is rejected.
   */

  const signs = new Set(
    durationKeys.map((key) => Math.sign(fields[key])).filter(Boolean),
  );

  if (signs.size > 1) {
    throw new RangeError("Duration fields must all have the same sign");
  }

  return fields;
}

/** True only for standalone clock inputs, not floating date-times. */
export function isStandaloneTime(value: TimeInput): boolean {
  return typeof value === "string"
    ? ISO_TIME_PATTERN.test(value)
    : inputKind(value) === "Temporal.PlainTime";
}
