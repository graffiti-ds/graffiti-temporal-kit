/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Provides localized formatting functions for dates, times, date-time ranges, time zones, UTC
 * offsets and calendar-related information.
 *
 * Native ECMAScript Intl APIs handle locale-specific formatting, including date ordering, month and
 * weekday names, clock conventions, numbering systems and time-zone names.
 *
 * The module distinguishes between two categories of date-time values:
 *
 * - Absolute values represent an exact moment on the timeline and are displayed in the configured
 *   time zone.
 *
 * - Floating values represent calendar dates or clock times without an associated time zone. They
 *   are rendered internally using UTC to preserve their original calendar and clock fields.
 *
 * Calendar calculations, such as ISO week numbers, quarters and age, use Gregorian calendar fields
 * independently of the display calendar.
 */

import { applyPattern, composeDateTime } from "./localization/translations.js";
import { DEFAULT_TIME_ZONE } from "./internal/constants.js";
import type {
  AgeFormatOptions,
  CalendarWeekOptions,
  DateFormatOptions,
  DateInput,
  DateTimeInput,
  DateTimeFormatOptions,
  FormatOptions,
  QuarterFormatOptions,
  TimeFormatOptions,
  TimeInput,
  TimeZoneFormatOptions,
  UtcOffsetFormatOptions,
} from "./types.js";
import {
  resolveDate,
  resolveDateTime,
  resolveTime,
  isStandaloneTime,
  toInstantMs,
  type ResolvedValue,
} from "./internal/input.js";
import { calendarParts, isoWeek, phrases } from "./internal/calendar.js";
import { dateTimeFormatter, numberFormatter } from "./internal/intl.js";

/**
 * Determines the formatting configuration for a resolved date or time.
 *
 * Absolute timestamps use the caller's configured time zone.
 *
 * Floating values are rendered using UTC because their internal timestamps are synthetic
 * representations of calendar and clock fields. Applying another time zone would incorrectly shift
 * those fields.
 *
 * The original formatting options are not modified.
 *
 * @param value - Resolved absolute or floating date-time value.
 * @param options - Shared formatting configuration.
 * @returns Formatting options with the appropriate rendering time zone.
 */
function outputOptions(
  value: ResolvedValue,
  options: FormatOptions,
): FormatOptions {
  return value.kind === "floating"
    ? { ...options, timeZone: DEFAULT_TIME_ZONE }
    : options;
}

/**
 * Validates additional native Intl.DateTimeFormat options.
 *
 * Time zone, calendar, numbering system and hour cycle belong to the library's shared formatting
 * configuration. They must not be supplied through the nested intl options object.
 *
 * Keeping these settings at a single configuration level avoids conflicting options and
 * inconsistent formatting behavior.
 *
 * @param intl - Additional native Intl formatting options.
 * @returns The supplied options, or an empty object when omitted.
 * @throws {TypeError} If the options contain a prohibited property.
 */
function validateIntl(
  intl?: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormatOptions {
  const forbidden = [
    "timeZone",
    "calendar",
    "numberingSystem",
    "hourCycle",
    "hour12",
  ];

  if (
    intl &&
    forbidden.some((key) => Object.prototype.hasOwnProperty.call(intl, key))
  ) {
    throw new TypeError(
      "Pass timeZone, calendar, numberingSystem and hourCycle as top-level options; use hourCycle instead of hour12",
    );
  }

  return intl ?? {};
}

/*
 * Individual date and time fields
 *
 * Native Intl.DateTimeFormat supports two approaches to formatting:
 *
 * - Style presets, such as dateStyle: "long".
 * - Individual fields, such as year: "numeric" and month: "short".
 *
 * These approaches cannot generally be combined in a single formatter. The following set identifies
 * individual fields so that automatic style presets can be omitted when the caller provides
 * explicit fields.
 */

const GRANULAR_INTL_FIELDS = new Set([
  "weekday",
  "era",
  "year",
  "month",
  "day",
  "dayPeriod",
  "hour",
  "minute",
  "second",
  "fractionalSecondDigits",
  "timeZoneName",
]);

/**
 * Creates native Intl options for formatting a calendar date.
 *
 * Uses the requested date style, defaulting to "long".
 *
 * If individual formatting fields are provided through the intl options, no automatic date-style
 * preset is added.
 *
 * This allows callers to choose between convenient presets and detailed control over the displayed
 * fields.
 *
 * @param options - Date formatting configuration.
 * @returns Effective native Intl.DateTimeFormat options.
 */
function dateIntl(options: DateFormatOptions = {}): Intl.DateTimeFormatOptions {
  const intl = validateIntl(options.intl);

  return Object.keys(intl).some((key) => GRANULAR_INTL_FIELDS.has(key))
    ? intl
    : { dateStyle: options.style ?? "long", ...intl };
}

/**
 * Creates native Intl options for formatting a clock time.
 *
 * Uses the requested time style, defaulting to "medium", which typically includes hours, minutes
 * and seconds.
 *
 * Individual fields supplied through the intl options prevent an automatic time-style preset from
 * being added.
 *
 * @param options - Time formatting configuration.
 * @returns Effective native Intl.DateTimeFormat options.
 */
function timeIntl(options: TimeFormatOptions = {}): Intl.DateTimeFormatOptions {
  const intl = validateIntl(options.intl);

  return Object.keys(intl).some((key) => GRANULAR_INTL_FIELDS.has(key))
    ? intl
    : { timeStyle: options.style ?? "medium", ...intl };
}

/**
 * Creates native Intl options for combined date and time formatting.
 *
 * The date portion uses the explicit dateStyle option, the shared style option, or "long" as its
 * default.
 *
 * The time portion uses the explicit timeStyle option, or "short" as its default.
 *
 * If individual formatting fields are supplied, automatic date and time style presets are omitted.
 *
 * @param options - Combined date and time formatting configuration.
 * @returns Effective native Intl.DateTimeFormat options.
 */
function dateTimeIntl(
  options: DateTimeFormatOptions = {},
): Intl.DateTimeFormatOptions {
  const intl = validateIntl(options.intl);

  return Object.keys(intl).some((key) => GRANULAR_INTL_FIELDS.has(key))
    ? intl
    : {
        dateStyle: options.dateStyle ?? options.style ?? "long",
        timeStyle: options.timeStyle ?? "short",
        ...intl,
      };
}

/**
 * Formats a single normalized date or time value.
 *
 * Selects the appropriate rendering time zone and retrieves a cached native formatter for the
 * effective locale and formatting options.
 *
 * The normalized timestamp is converted to a JavaScript Date before being passed to Intl.
 *
 * @param value - Resolved absolute or floating date-time value.
 * @param options - Shared formatting configuration.
 * @param intl - Native options describing the fields to display.
 * @returns The localized date or time string.
 */
function render(
  value: ResolvedValue,
  options: FormatOptions,
  intl: Intl.DateTimeFormatOptions,
): string {
  return dateTimeFormatter(outputOptions(value, options), intl).format(
    new Date(value.ms),
  );
}

/**
 * Formats two timestamps as a localized range.
 *
 * Uses native Intl.DateTimeFormat.formatRange() when available. Native range formatting can combine
 * shared date or time components according to locale-specific formatting conventions.
 *
 * For example, two dates in the same month may be displayed as "3–7 December 2026" instead of
 * repeating the month and year.
 *
 * On runtimes without native range formatting, each endpoint is formatted separately and joined
 * with an en dash.
 *
 * If both endpoints produce identical formatted strings, the fallback displays the value only once.
 *
 * @param formatter - Native formatter used for both endpoints.
 * @param start - Normalized start timestamp in milliseconds.
 * @param end - Normalized end timestamp in milliseconds.
 * @returns The localized range string.
 */
function rangeText(
  formatter: Intl.DateTimeFormat,
  start: number,
  end: number,
  options: FormatOptions,
): string {
  /*
   * Prefer native locale-aware range formatting when supported.
   */

  if (typeof formatter.formatRange === "function") {
    return formatter.formatRange(new Date(start), new Date(end));
  }

  /*
   * Fallback for older runtimes.
   *
   * Format the endpoints independently and avoid repeating identical representations.
   */

  const first = formatter.format(new Date(start));
  const last = formatter.format(new Date(end));

  return first === last
    ? first
    : applyPattern(phrases(options).rangePattern ?? "{start} – {end}", {
        start: first,
        end: last,
      });
}

/**
 * Validates and formats two normalized range endpoints.
 *
 * Both endpoints must use the same representation category: either absolute timestamps or floating
 * values.
 *
 * Mixing absolute and floating values is rejected because they do not share the same timeline
 * semantics.
 *
 * Reversed ranges are normally rejected. When overnight ranges are explicitly permitted, the
 * endpoints are formatted separately in their original order.
 *
 * @param a - Resolved range start.
 * @param b - Resolved range end.
 * @param options - Shared formatting configuration.
 * @param intl - Native options used to format both endpoints.
 * @param allowOvernight - Whether a start later than the end is permitted.
 * Defaults to false.
 * @returns The localized range string.
 * @throws {TypeError} If absolute and floating endpoints are mixed.
 * @throws {RangeError} If the range is reversed and overnight ranges
 * are not permitted.
 */
function renderRange(
  a: ResolvedValue,
  b: ResolvedValue,
  options: FormatOptions,
  intl: Intl.DateTimeFormatOptions,
  allowOvernight = false,
): string {
  /*
   * Ensure that both endpoints have compatible time-zone semantics.
   */

  if (a.kind !== b.kind) {
    throw new TypeError(
      "Range endpoints must both be absolute or both floating",
    );
  }

  const formatter = dateTimeFormatter(outputOptions(a, options), intl);

  /*
   * Handle reversed ranges.
   *
   * An overnight clock-time range such as 22:00–06:00 must retain its original endpoint order
   * rather than being sorted.
   */

  if (a.ms > b.ms) {
    if (!allowOvernight) {
      throw new RangeError("Range start must not be later than end");
    }

    return applyPattern(phrases(options).rangePattern ?? "{start}–{end}", {
      start: formatter.format(new Date(a.ms)),
      end: formatter.format(new Date(b.ms)),
    });
  }

  return rangeText(formatter, a.ms, b.ms, options);
}

/**
 * Formats a localized calendar date.
 *
 * Absolute timestamps are converted to the configured time zone. Floating calendar dates retain
 * their original calendar fields.
 *
 * The default display style is "long".
 *
 * @param value - Absolute or floating date input.
 * @param options - Locale, time-zone, calendar and display configuration.
 * @returns The localized date string.
 *
 * @example
 * ```typescript
 * formatDate("2026-12-03", { locale: "en-GB" });
 * // "3 December 2026"
 *
 * formatDate("2026-12-03", { locale: "de-DE" });
 * // "3. Dezember 2026"
 * ```
 */
export function formatDate(
  value: DateInput,
  options: DateFormatOptions = {},
): string {
  return render(resolveDate(value), options, dateIntl(options));
}

/**
 * Formats a localized clock time.
 *
 * Absolute timestamps are converted to the configured time zone. Floating clock times are displayed
 * without a time-zone conversion.
 *
 * The default display style is "medium", which typically includes hours, minutes and seconds.
 *
 * The hourCycle option controls whether a 12-hour or 24-hour clock representation is used.
 *
 * @param value - Absolute or floating time input.
 * @param options - Locale, time-zone and clock display configuration.
 * @returns The localized clock-time string.
 *
 * @example
 * ```typescript
 * formatTime("14:30:25", { locale: "en-GB" });
 * // "14:30:25"
 *
 * formatTime("14:30:25", { style: "short" });
 * // "14:30"
 * ```
 */
export function formatTime(
  value: TimeInput,
  options: TimeFormatOptions = {},
): string {
  return render(resolveTime(value), options, timeIntl(options));
}

/**
 * Formats a localized combination of calendar date and clock time.
 *
 * The input must contain both date and time information. A plain calendar date without a time
 * component is not accepted.
 *
 * The date and time portions can use independent display styles. By default, the date uses the long
 * style and the time uses the short style.
 *
 * @param value - Absolute or floating date-time input.
 * @param options - Locale, time-zone, calendar and display configuration.
 * @returns The localized date-time string.
 * @throws {TypeError} If the input contains only a calendar date.
 *
 * @example
 * ```typescript
 * formatDateTime("2026-12-03T14:30:00", {
 *   locale: "en-GB",
 *   dateStyle: "long",
 *   timeStyle: "short"
 * });
 * ```
 */
export function formatDateTime(
  value: DateTimeInput,
  options: DateTimeFormatOptions = {},
): string {
  return render(resolveDateTime(value), options, dateTimeIntl(options));
}

/**
 * Formats a range between two calendar dates.
 *
 * Both endpoints must be either absolute timestamps or floating dates. The start must not be later
 * than the end.
 *
 * Native Intl range formatting combines shared date components where supported by the locale and
 * runtime.
 *
 * The endpoints are displayed as supplied. This function does not calculate the duration or
 * interpret an exclusive end date.
 *
 * @param start - First date in the range.
 * @param end - Last date in the range.
 * @param options - Locale, time-zone, calendar and display configuration.
 * @returns The localized date range.
 * @throws {TypeError} If absolute and floating endpoints are mixed.
 * @throws {RangeError} If the start is later than the end.
 *
 * @example
 * ```typescript
 * formatDateRange("2026-12-03", "2026-12-07", {
 *   locale: "en-GB"
 * });
 * // For example, "3–7 December 2026"
 * ```
 */
export function formatDateRange(
  start: DateInput,
  end: DateInput,
  options: DateFormatOptions = {},
): string {
  return renderRange(
    resolveDate(start),
    resolveDate(end),
    options,
    dateIntl(options),
  );
}

/**
 * Formats a range between two clock times.
 *
 * The default display style is "short", which typically includes hours and minutes without seconds.
 *
 * Floating clock-time ranges may cross midnight. For example, a range from 22:00 to 06:00 is
 * displayed in that order.
 *
 * Absolute timestamps must be supplied in chronological order.
 *
 * This function formats the endpoints and does not calculate the elapsed duration of the range.
 *
 * @param start - First time in the range.
 * @param end - Last time in the range.
 * @param options - Locale, time-zone and clock display configuration.
 * @returns The localized time range.
 * @throws {TypeError} If absolute and floating endpoints are mixed.
 * @throws {RangeError} If an absolute start is later than its end.
 *
 * @example
 * ```typescript
 * formatTimeRange("08:00", "16:30");
 * // A localized representation of "08:00–16:30"
 *
 * formatTimeRange("22:00", "06:00");
 * // A localized overnight range
 * ```
 */
export function formatTimeRange(
  start: TimeInput,
  end: TimeInput,
  options: TimeFormatOptions = {},
): string {
  const a = resolveTime(start),
    b = resolveTime(end);

  return renderRange(
    a,
    b,
    options,
    timeIntl({ ...options, style: options.style ?? "short" }),
    isStandaloneTime(start) && isStandaloneTime(end),
  );
}

/**
 * Formats a range between two combined date and time values.
 *
 * Both endpoints must contain date and time information and use compatible absolute or floating
 * representations.
 *
 * When both endpoints fall on the same calendar day and no explicit intl options are supplied, the
 * date is displayed only once, followed by the localized time range.
 *
 * Ranges spanning multiple calendar days, or using explicit intl options, are passed to the general
 * range formatter.
 *
 * @param start - First date-time in the range.
 * @param end - Last date-time in the range.
 * @param options - Locale, time-zone, calendar and display configuration.
 * @returns The localized date-time range.
 * @throws {TypeError} If incompatible endpoints or plain dates are supplied.
 * @throws {RangeError} If the start is later than the end.
 *
 * @example
 * ```typescript
 * formatDateTimeRange(
 *   "2026-12-03T08:00",
 *   "2026-12-03T16:30",
 *   { locale: "en-GB" }
 * );
 * ```
 */
export function formatDateTimeRange(
  start: DateTimeInput,
  end: DateTimeInput,
  options: DateTimeFormatOptions = {},
): string {
  const a = resolveDateTime(start),
    b = resolveDateTime(end);

  /*
   * Validate endpoint compatibility and chronological ordering.
   */

  if (a.kind !== b.kind) {
    throw new TypeError(
      "Range endpoints must both be absolute or both floating",
    );
  }

  if (a.ms > b.ms) {
    throw new RangeError("Range start must not be later than end");
  }

  /*
   * Determine the calendar dates of both endpoints in the appropriate time zone.
   */

  const opts = outputOptions(a, options);

  const pa = calendarParts(a, options),
    pb = calendarParts(b, options);

  /*
   * Same-day range
   *
   * Display the shared calendar date once and format the clock times as a separate range.
   *
   * The translated date-time separator joins the two portions.
   */

  if (
    !options.intl &&
    pa.year === pb.year &&
    pa.month === pb.month &&
    pa.day === pb.day
  ) {
    const date = render(a, options, {
      dateStyle: options.dateStyle ?? options.style ?? "long",
    });

    const time = rangeText(
      dateTimeFormatter(opts, {
        timeStyle: options.timeStyle ?? "short",
      }),
      a.ms,
      b.ms,
      options,
    );

    return composeDateTime(date, time, options);
  }

  /*
   * General date-time range
   *
   * Delegate ranges spanning multiple dates or using explicit Intl configuration to the common
   * range formatter.
   */

  return renderRange(a, b, options, dateTimeIntl(options));
}

/**
 * Formats the localized month and year of a calendar date.
 *
 * Useful for calendar headings, monthly reports and period selectors.
 *
 * The short and medium styles use abbreviated month names. The long and full styles use complete
 * month names.
 *
 * Additional native Intl options may override or extend these default formatting fields.
 *
 * @param value - Absolute or floating date input.
 * @param options - Locale, calendar, time-zone and display configuration.
 * @returns The localized month and year.
 *
 * @example
 * ```typescript
 * formatMonth("2026-12-03", { locale: "en-GB" });
 * // "December 2026"
 * ```
 */
export function formatMonth(
  value: DateInput,
  options: DateFormatOptions = {},
): string {
  const resolved = resolveDate(value);

  const month =
    options.style === "short" || options.style === "medium" ? "short" : "long";

  return render(resolved, options, {
    month,
    year: "numeric",
    ...validateIntl(options.intl),
  });
}

/**
 * Formats the localized weekday name of a calendar date.
 *
 * Absolute timestamps are evaluated in the configured time zone. Floating dates retain their
 * original calendar date.
 *
 * The short and medium styles use abbreviated weekday names. The long and full styles use complete
 * weekday names.
 *
 * @param value - Absolute or floating date input.
 * @param options - Locale, calendar, time-zone and display configuration.
 * @returns The localized weekday name.
 *
 * @example
 * ```typescript
 * formatWeekday("2026-12-03", { locale: "en-GB" });
 * // "Thursday"
 *
 * formatWeekday("2026-12-03", { locale: "de-DE" });
 * // "Donnerstag"
 * ```
 */
export function formatWeekday(
  value: DateInput,
  options: DateFormatOptions = {},
): string {
  const resolved = resolveDate(value);

  const weekday =
    options.style === "short" || options.style === "medium" ? "short" : "long";

  return render(resolved, options, {
    weekday,
    ...validateIntl(options.intl),
  });
}

/**
 * Formats the localized display name of a time zone.
 *
 * The name depends on the selected locale, display style and reference instant.
 *
 * A reference instant is necessary because some time zones use different names during standard time
 * and daylight saving time.
 *
 * The current time is used when no explicit reference is supplied.
 *
 * Native Intl provides the localized name. If no time-zone name component is returned, the original
 * time-zone identifier is used.
 *
 * @param timeZone - Time-zone identifier supported by native Intl.
 * @param options - Locale, display style and reference instant.
 * @returns The localized time-zone name or original identifier.
 * @throws {RangeError} If the time-zone identifier is invalid.
 *
 * @example
 * ```typescript
 * formatTimeZone("Europe/Berlin", {
 *   locale: "en-GB",
 *   style: "longGeneric"
 * });
 * // "Central European Time"
 * ```
 */
export function formatTimeZone(
  timeZone: string,
  options: TimeZoneFormatOptions = {},
): string {
  const timestamp =
    options.at === undefined ? Date.now() : toInstantMs(options.at);

  const formatter = dateTimeFormatter(
    { ...options, timeZone },
    {
      timeZoneName: options.style ?? "long",
      year: "numeric",
    },
  );

  /*
   * Extract only the time-zone name from the formatted date parts. The date component itself is not
   * included in the result.
   */

  return (
    formatter
      .formatToParts(new Date(timestamp))
      .find((part) => part.type === "timeZoneName")?.value ?? timeZone
  );
}

/**
 * Formats an offset relative to Coordinated Universal Time (UTC).
 *
 * Accepts either a numeric offset expressed in whole minutes or a time-zone identifier supported by
 * native Intl.
 *
 * For named time zones, the applicable offset is determined at the reference instant. This accounts
 * for daylight saving time and historical changes to time-zone rules.
 *
 * The configured time zone is used when no explicit argument is supplied. Otherwise, the default
 * time zone is UTC.
 *
 * Unlike localized time-zone names, UTC offsets use a consistent technical representation with
 * Latin digits.
 *
 * Historical offsets containing seconds are preserved when the runtime exposes them.
 *
 * @param zoneOrMinutes - Time-zone identifier or signed offset in minutes.
 * @param options - Optional default time zone and reference instant.
 * @returns An offset such as "UTC+01:00" or "UTC-05:30".
 * @throws {RangeError} If a numeric offset is invalid, the time-zone
 * identifier is unsupported or the runtime cannot determine its offset.
 *
 * @example
 * ```typescript
 * formatUtcOffset(330);
 * // "UTC+05:30"
 *
 * formatUtcOffset(-300);
 * // "UTC-05:00"
 *
 * formatUtcOffset("Europe/Berlin", {
 *   at: "2026-12-03T12:00:00Z"
 * });
 * // "UTC+01:00"
 * ```
 */
export function formatUtcOffset(
  zoneOrMinutes: string | number | undefined = undefined,
  options: UtcOffsetFormatOptions = {},
): string {
  /*
   * Select the explicit argument, configured time zone or library default, in that order.
   */

  zoneOrMinutes ??= options.timeZone ?? DEFAULT_TIME_ZONE;

  /*
   * Numeric offsets
   *
   * A numeric value represents a whole number of minutes. Reject fractional offsets and values
   * outside the accepted range.
   */

  if (typeof zoneOrMinutes === "number") {
    if (!Number.isInteger(zoneOrMinutes) || Math.abs(zoneOrMinutes) > 24 * 60) {
      throw new RangeError(
        "UTC offset must be integer minutes within +/-24 hours",
      );
    }

    return offsetString(zoneOrMinutes);
  }

  /*
   * Named time-zone offsets
   *
   * Use Intl to determine the GMT offset at the reference instant. English formatting provides the
   * expected GMT prefix and Latin digits independently of the application's display locale.
   */

  const timestamp =
    options.at === undefined ? Date.now() : toInstantMs(options.at);

  const formatter = dateTimeFormatter(
    { locale: "en-US", timeZone: zoneOrMinutes, numberingSystem: "latn" },
    { timeZoneName: "longOffset" },
  );

  const raw = formatter
    .formatToParts(new Date(timestamp))
    .find((part) => part.type === "timeZoneName")?.value;

  /*
   * Some runtimes represent a zero offset simply as "GMT".
   */

  if (raw === "GMT") {
    return "UTC+00:00";
  }

  /*
   * Parse the offset returned by Intl.
   *
   * Accept hours, optional minutes and optional seconds. Historical time-zone offsets may include
   * seconds even though modern offsets are generally expressed in whole minutes.
   */

  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?$/.exec(
    raw ?? "",
  );

  if (!match) {
    throw new RangeError(
      "Runtime cannot determine UTC offset for the requested zone",
    );
  }

  const offset =
    (Number(match[2]) * 60 + Number(match[3] ?? 0)) *
    (match[1] === "-" ? -1 : 1);

  const seconds = Number(match[4] ?? 0);

  /*
   * Preserve the negative sign for historical offsets whose hour and minute components are both
   * zero.
   *
   * Append seconds only when they are nonzero.
   */

  const prefix =
    offset === 0 && match[1] === "-" ? "UTC-00:00" : offsetString(offset);

  return seconds ? `${prefix}:${String(seconds).padStart(2, "0")}` : prefix;
}

/**
 * Converts a signed offset in minutes into a UTC offset string.
 *
 * Splits the absolute offset into hours and remaining minutes, padding both components to at least
 * two digits.
 *
 * The original sign determines whether the offset is ahead of or behind UTC. Zero is represented
 * with a positive sign.
 *
 * @param minutes - Signed offset expressed in whole minutes.
 * @returns An offset in UTC±HH:mm notation.
 */
function offsetString(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);

  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/**
 * Formats the ISO calendar week and corresponding week-year.
 *
 * ISO weeks begin on Monday, and week 1 contains January 4. The ISO week-year may differ from the
 * ordinary calendar year for dates near the beginning or end of a year.
 *
 * Week calculations use Gregorian calendar fields independently of the selected display calendar.
 *
 * The week label comes from the translation catalog, while the week number and year use native
 * localized number formatting.
 *
 * Digit grouping is disabled because week numbers and years are identifiers rather than ordinary
 * quantities.
 *
 * @param value - Absolute or floating date input.
 * @param options - Locale, time-zone and numbering configuration.
 * @returns A localized calendar-week label and week-year.
 *
 * @example
 * ```typescript
 * formatCalendarWeek("2026-12-03", {
 *   locale: "de-DE"
 * });
 * // A localized representation of week 49, 2026
 * ```
 */
export function formatCalendarWeek(
  value: DateInput,
  options: CalendarWeekOptions = {},
): string {
  const week = isoWeek(calendarParts(resolveDate(value), options));

  const n = numberFormatter(options, {
    useGrouping: false,
  });

  const terms = phrases(options);
  return applyPattern(terms.calendarWeekPattern ?? "{label}{week} {year}", {
    label: terms.calendarWeek,
    week: n.format(week.week),
    year: n.format(week.year),
  });
}

/**
 * Formats the Gregorian calendar quarter and year of a date.
 *
 * A Gregorian year is divided into four calendar quarters:
 *
 * - Quarter 1: January through March.
 * - Quarter 2: April through June.
 * - Quarter 3: July through September.
 * - Quarter 4: October through December.
 *
 * Quarter calculations are independent of the selected display calendar and do not support custom
 * financial years.
 *
 * The quarter label is obtained from the translation catalog. Its numeric components use native
 * localized number formatting.
 *
 * @param value - Absolute or floating date input.
 * @param options - Locale, time-zone and numbering configuration.
 * @returns The localized quarter and calendar year.
 *
 * @example
 * ```typescript
 * formatQuarter("2026-12-03", {
 *   locale: "en-GB"
 * });
 * // "Q4 2026"
 * ```
 */
export function formatQuarter(
  value: DateInput,
  options: QuarterFormatOptions = {},
): string {
  const parts = calendarParts(resolveDate(value), options);

  const n = numberFormatter(options, {
    useGrouping: false,
  });

  const terms = phrases(options);
  return applyPattern(terms.quarterPattern ?? "{label}{quarter} {year}", {
    label: terms.quarter,
    quarter: n.format(Math.ceil(parts.month / 3)),
    year: n.format(parts.year),
  });
}

/**
 * Formats a person's completed age in years.
 *
 * Age is calculated by comparing the Gregorian birth date with the calendar date of the reference
 * instant in the configured time zone.
 *
 * Unlike elapsed-time calculations, this method does not assume a fixed number of days per year.
 *
 * The current year counts as completed only when the person's birthday has been reached.
 *
 * Birth dates later than the reference calendar date are rejected. February 29 birthdays reach
 * their next completed year on March 1 in non-leap years.
 *
 * Native Intl.NumberFormat provides the localized year unit, including language-specific
 * pluralization.
 *
 * @param birthDate - Absolute or floating birth date.
 * @param options - Locale, reference instant and display configuration.
 * @returns The localized age expressed in completed years.
 * @throws {RangeError} If the birth date is in the future.
 *
 * @example
 * ```typescript
 * formatAge("1984-05-15", {
 *   locale: "en-GB",
 *   now: "2026-12-03T12:00:00Z"
 * });
 * // "42 years"
 * ```
 */
export function formatAge(
  birthDate: DateInput,
  options: AgeFormatOptions = {},
): string {
  /*
   * Resolve the Gregorian birth date and reference calendar date.
   */

  const birth = calendarParts(resolveDate(birthDate), options);

  const now = calendarParts(
    {
      ms: options.now === undefined ? Date.now() : toInstantMs(options.now),
      kind: "instant",
    },
    options,
  );

  /*
   * Calculate the difference between the calendar years.
   *
   * Subtract one year if the birthday has not yet occurred in the reference calendar year.
   */

  const years =
    now.year -
    birth.year -
    (now.month < birth.month ||
    (now.month === birth.month && now.day < birth.day)
      ? 1
      : 0);

  /*
   * Negative ages indicate a birth date in the future.
   */

  if (years < 0) {
    throw new RangeError("Birth date is in the future");
  }

  /*
   * Format the completed years using the native localized year unit, including the appropriate
   * singular or plural form.
   */

  return numberFormatter(options, {
    style: "unit",
    unit: "year",
    unitDisplay: options.style ?? "long",
  }).format(years);
}
