/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Provides internal calendar utilities for date, relative-time and friendly-time formatting.
 *
 * Calendar calculations use the Gregorian calendar and the configured time zone, independently of
 * the locale, calendar and numbering system selected for displaying formatted values.
 *
 * This separation ensures that calendar operations such as determining yesterday, calculating ISO
 * week numbers and finding the beginning of the next day are not affected by presentation settings.
 */

import {
  dateDayIndex,
  type CalendarParts,
  type ResolvedValue,
  utcMs,
} from "./input.js";
import { dateTimeFormatter, getTimeZone } from "./intl.js";
import {
  MILLISECONDS_PER_DAY,
  MILLISECONDS_PER_HOUR,
  MAX_DATE_TIMESTAMP,
} from "./constants.js";
import type { FormatOptions } from "../types.js";

export { localeTag, phrases } from "../localization/translations.js";
import { localeTag } from "../localization/translations.js";

/**
 * Converts the first character of a string to uppercase using locale-specific casing rules.
 *
 * Unlike ordinary uppercase conversion, locale-aware conversion respects language-specific rules,
 * such as the dotted uppercase I in Turkish.
 *
 * The remaining characters are left unchanged.
 *
 * @param value - String to capitalize.
 * @param options - Formatting options used to determine the locale.
 * @returns The capitalized string, or the original empty string.
 */
export function capitalize(value: string, options: FormatOptions): string {
  return value
    ? value[0]!.toLocaleUpperCase(localeTag(options)) + value.slice(1)
    : value;
}

/**
 * Extracts the Gregorian calendar year, month and day from a resolved value.
 *
 * Floating values represent calendar dates or local date-times without an associated time zone.
 * Their calendar fields are stored internally using UTC and must not be shifted to another time
 * zone.
 *
 * Absolute values represent specific points in time. Their calendar fields are determined using the
 * configured time zone.
 *
 * @param value - A resolved absolute or floating date-time value.
 * @param options - Formatting options used to determine the time zone.
 * @returns Gregorian calendar year, month and day.
 */
export function calendarParts(
  value: ResolvedValue,
  options: FormatOptions,
): CalendarParts {
  /*
   * Floating values
   *
   * Read the stored calendar fields directly without applying a time-zone conversion.
   */

  if (value.kind === "floating") {
    const date = new Date(value.ms);

    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
    };
  }

  /*
   * Absolute values
   *
   * Use Intl to determine the local calendar date in the configured time zone, including applicable
   * daylight saving time rules.
   *
   * Explicitly select the Gregorian calendar and Latin digits so that the extracted fields remain
   * suitable for numeric calculations, regardless of the user's presentation locale.
   */

  const fmt = dateTimeFormatter(
    {
      locale: "en-US-u-ca-gregory-nu-latn",
      timeZone: getTimeZone(options),
      calendar: "gregory",
      numberingSystem: "latn",
    },
    { year: "numeric", month: "2-digit", day: "2-digit", era: "short" },
  );

  /*
   * Extract individual calendar fields rather than parsing a formatted date string. This avoids
   * dependencies on date ordering, separators and other locale-specific formatting conventions.
   */

  const parts = fmt.formatToParts(new Date(value.ms));
  const get = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    // Intl Gregorian years are era-relative; convert BC to the extended year.
    year:
      parts.find((part) => part.type === "era")?.value === "BC"
        ? 1 - get("year")
        : get("year"),
    month: get("month"),
    day: get("day"),
  };
}

/**
 * Calculates the signed difference in calendar days between two values.
 *
 * Unlike elapsed-time calculations, this operation compares calendar dates rather than the number
 * of milliseconds between two instants.
 *
 * For example, two timestamps separated by only a few minutes may belong to different calendar days
 * if they cross local midnight.
 *
 * A calendar day may also contain 23 or 25 hours during daylight saving time transitions.
 *
 * @param a - First resolved date-time value.
 * @param b - Second resolved date-time value.
 * @param options - Formatting options used to determine the time zone.
 * @returns The calendar-day difference of a minus b. Positive values
 * indicate that a falls on a later calendar day, negative values indicate an earlier calendar day,
 * and zero indicates the same day.
 */
export function calendarDifference(
  a: ResolvedValue,
  b: ResolvedValue,
  options: FormatOptions,
): number {
  return (
    dateDayIndex(calendarParts(a, options)) -
    dateDayIndex(calendarParts(b, options))
  );
}

/**
 * Determines whether two values belong to the same calendar day.
 *
 * Absolute timestamps are compared in the configured time zone. Floating dates retain their
 * original calendar fields.
 *
 * The time of day does not affect the result.
 *
 * @param a - First resolved date-time value.
 * @param b - Second resolved date-time value.
 * @param options - Formatting options used to determine the time zone.
 * @returns True if both values belong to the same calendar day.
 */
export function isSameCalendarDay(
  a: ResolvedValue,
  b: ResolvedValue,
  options: FormatOptions,
): boolean {
  return calendarDifference(a, b, options) === 0;
}

/**
 * Calculates the ISO 8601 calendar week and corresponding week-year for a Gregorian calendar date.
 *
 * ISO calendar weeks follow these rules:
 *
 * - Each week begins on Monday and ends on Sunday.
 * - The first week of a year contains January 4.
 * - The Thursday of a week determines its week-year.
 *
 * The ISO week-year may differ from the ordinary calendar year. For example, December 30, 2024
 * belongs to week 1 of 2025.
 *
 * @param parts - Gregorian calendar year, month and day.
 * @returns The ISO week number and its associated week-year.
 */
export function isoWeek(parts: CalendarParts): { week: number; year: number } {
  /*
   * Represent the calendar date using UTC to avoid interference from the runtime's local time zone
   * or daylight saving time.
   */

  const day = new Date(utcMs(parts.year, parts.month, parts.day));

  /*
   * Convert JavaScript's Sunday-based weekday numbering to Monday-based ISO weekday numbering,
   * where Monday is 0 and Sunday is 6.
   */

  const weekday = (day.getUTCDay() + 6) % 7;

  /*
   * Move to Thursday of the same week. The calendar year containing this Thursday is the ISO
   * week-year.
   */

  day.setUTCDate(day.getUTCDate() + 3 - weekday);

  const year = day.getUTCFullYear();

  /*
   * January 4 always belongs to the first ISO week of the year. Determine the Thursday of that week
   * as the reference date.
   */

  const januaryFourth = utcMs(year, 1, 4);
  const offset = (new Date(januaryFourth).getUTCDay() + 6) % 7;
  const firstThursday = januaryFourth + (3 - offset) * MILLISECONDS_PER_DAY;

  /*
   * Calculate the number of complete weeks between the two Thursdays. Add one because ISO week
   * numbering starts at week 1 rather than 0.
   */

  return {
    year,
    week:
      1 +
      Math.round((day.getTime() - firstThursday) / (7 * MILLISECONDS_PER_DAY)),
  };
}

/**
 * Finds the beginning of the next calendar day in the configured time zone.
 *
 * The result is an absolute timestamp representing the next detected transition to a later local
 * calendar date, normally at midnight.
 *
 * Rather than assuming that a calendar day always contains 24 hours, this function searches the
 * absolute timeline for the date boundary. This accounts for ordinary daylight saving time
 * transitions and resulting shorter or longer calendar days.
 *
 * The result can be used to determine when calendar-relative labels, such as Today, Yesterday and
 * Tomorrow, should be refreshed.
 *
 * @param nowMs - Reference timestamp in Unix epoch milliseconds.
 * @param options - Formatting options used to determine the time zone.
 * @returns The detected calendar-day boundary in Unix epoch milliseconds, or null if no boundary
 * is found within the search range.
 */
export function nextMidnight(
  nowMs: number,
  options: FormatOptions,
): number | null {
  /*
   * Determine the current calendar date and convert it into a sequential day index for efficient
   * comparisons.
   */

  const today = calendarParts({ ms: nowMs, kind: "instant" }, options);
  const day = dateDayIndex(today);

  /*
   * Establish the search interval.
   *
   * Search up to 36 hours ahead to accommodate ordinary variations in calendar-day length caused by
   * time-zone offset changes.
   *
   * Restrict the upper boundary to the maximum timestamp supported by JavaScript Date.
   */

  let low = nowMs;
  let high = Math.min(nowMs + 36 * MILLISECONDS_PER_HOUR, MAX_DATE_TIMESTAMP);

  /*
   * Ensure that the search interval is valid and that its upper boundary belongs to a later
   * calendar day.
   *
   * If no later day is reachable within this interval, return null.
   */

  if (
    high <= low ||
    dateDayIndex(calendarParts({ ms: high, kind: "instant" }, options)) <= day
  ) {
    return null;
  }

  /*
   * Locate the calendar-day boundary using binary search.
   *
   * If the midpoint belongs to a later calendar day, continue searching the earlier half of the
   * interval. Otherwise, continue searching the later half.
   *
   * Repeat until the two boundaries are only one millisecond apart.
   */

  while (high - low > 1) {
    const mid = low + Math.floor((high - low) / 2);

    if (
      dateDayIndex(calendarParts({ ms: mid, kind: "instant" }, options)) > day
    ) {
      high = mid;
    } else {
      low = mid;
    }
  }

  /*
   * Return the detected first millisecond of the later calendar day.
   */

  return high;
}
