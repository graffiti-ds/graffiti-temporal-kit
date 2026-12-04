/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Provides a factory for creating reusable date and time formatters with shared configuration.
 *
 * A configured formatter allows applications to define common settings, such as locale, time zone,
 * calendar and custom translations, once instead of supplying them to every formatting function.
 *
 * Individual method calls can override these defaults without modifying the stored configuration.
 *
 * The formatter delegates all formatting operations to the standalone functions. It does not
 * duplicate formatting logic or maintain its own formatter caches.
 */

import { canonicalTranslations } from "./localization/translations.js";
import { DEFAULT_TIME_ZONE } from "./internal/constants.js";
import type {
  AgeFormatOptions,
  CalendarWeekOptions,
  CountdownOptions,
  DateFormatOptions,
  DateInput,
  DateTimeInput,
  DateTimeFormatOptions,
  DateTimeFormatter,
  DurationFormatOptions,
  DurationInput,
  ElapsedTimeOptions,
  FormatOptions,
  FriendlyTimeOptions,
  InstantInput,
  QuarterFormatOptions,
  RefreshOptions,
  RelativeDateOptions,
  RelativeTimeOptions,
  TimeFormatOptions,
  TimeInput,
  TimeZoneFormatOptions,
  UtcOffsetFormatOptions,
} from "./types.js";
import {
  formatDate,
  formatTime,
  formatDateTime,
  formatDateRange,
  formatTimeRange,
  formatDateTimeRange,
  formatMonth,
  formatWeekday,
  formatTimeZone,
  formatUtcOffset,
  formatCalendarWeek,
  formatQuarter,
  formatAge,
} from "./date.js";
import {
  formatRelativeTime,
  formatRelativeDate,
  formatFriendlyTime,
  getNextRefreshAt,
} from "./relative.js";
import {
  formatDuration,
  formatElapsedTime,
  formatCountdown,
} from "./duration.js";

/**
 * Combines shared formatter defaults with options supplied for an individual formatting operation.
 *
 * Per-call options take precedence over the stored defaults.
 *
 * Translation catalogs require special handling because they contain nested records grouped by
 * locale. Individual translation labels are merged so that overriding one label does not discard
 * the remaining default translations for that locale.
 *
 * Neither the stored defaults nor the supplied overrides are modified.
 *
 * @typeParam T - Formatting option type required by the target function.
 * @param defaults - Read-only shared formatter configuration.
 * @param overrides - Optional configuration for the individual call.
 * @returns The combined formatting options.
 */
function combine<T extends FormatOptions>(
  defaults: Readonly<FormatOptions>,
  overrides?: T,
): T {
  /*
   * Merge translation catalogs
   *
   * Preserve all locales from the default catalog and include any additional locales supplied
   * through the per-call options.
   *
   * If neither configuration contains translations, leave the translation catalog undefined.
   */

  const custom =
    overrides?.translations && canonicalTranslations(overrides.translations);
  let translations = defaults.translations;
  if (custom) {
    const merged = { ...translations };
    for (const [key, labels] of Object.entries(custom)) {
      merged[key] = { ...translations?.[key], ...labels };
    }
    translations = canonicalTranslations(merged);
  }

  return {
    ...defaults,
    ...overrides,
    translations,
  } as T;
}

/** Resolves explicit, per-call, configured and library-default zones in order. */
function resolveZone<T extends string | number>(
  explicit: T | undefined,
  options: { timeZone?: string } | undefined,
  defaults: FormatOptions,
): T | string {
  return (
    explicit ?? options?.timeZone ?? defaults.timeZone ?? DEFAULT_TIME_ZONE
  );
}

/**
 * Creates a reusable date and time formatter with shared default options.
 *
 * The returned formatter exposes the standalone formatting functions through a single object. Each
 * method automatically applies the configured defaults and accepts optional per-call overrides.
 *
 * The formatter and its stored configuration are frozen. Locale lists and nested translation
 * records are copied before freezing so that subsequent changes to the caller's original
 * configuration do not affect the formatter.
 *
 * No global configuration is created or modified. Multiple formatter instances can coexist with
 * different locale, time-zone and translation settings.
 *
 * @param options - Shared locale, time-zone, calendar, numbering-system
 * and translation configuration.
 *
 * @returns An immutable configured formatter.
 *
 * @example
 * ```typescript
 * const formatter = createDateTimeFormatter({
 *   locale: "de-DE",
 *   timeZone: "Europe/Berlin",
 *   hourCycle: "h23"
 * });
 *
 * formatter.date("2026-12-03");
 * // "3. Dezember 2026"
 *
 * formatter.time("14:30", { style: "short" });
 * // "14:30"
 *
 * formatter.date("2026-12-03", { locale: "en-GB" });
 * // "3 December 2026"
 * ```
 *
 * @example
 * ```typescript
 * const formatter = createDateTimeFormatter({
 *   locale: "de-DE",
 *   translations: {
 *     de: {
 *       justNow: "Soeben"
 *     }
 *   }
 * });
 *
 * formatter.relative("2026-12-03T12:00:00Z", {
 *   now: "2026-12-03T12:00:03Z",
 *   numeric: "auto",
 *   justNowThreshold: 10
 * });
 * // "Soeben"
 * ```
 */
export function createDateTimeFormatter(
  options: FormatOptions = {},
): DateTimeFormatter {
  /*
   * Copy and freeze custom translations
   *
   * Object.freeze() is shallow, so freezing the outer translation catalog alone would still allow
   * individual locale records to be modified.
   *
   * Copy and freeze each locale record before freezing the complete catalog. This isolates the
   * formatter from later changes to the caller's original translation objects.
   */

  const translations = options.translations
    ? canonicalTranslations(options.translations)
    : undefined;

  /*
   * Create the stored default configuration
   *
   * Copy the supplied options rather than retaining the original configuration object.
   *
   * Locale fallback lists are copied and frozen because arrays are reference values. Individual
   * locale identifiers are strings and therefore do not require additional copying.
   *
   * The resulting defaults cannot be modified through the formatter.
   */

  const defaults: Readonly<FormatOptions> = Object.freeze({
    ...options,
    locale: Array.isArray(options.locale)
      ? Object.freeze([...options.locale])
      : options.locale,
    translations,
  });

  /*
   * Create the formatter
   *
   * Each method delegates to the corresponding standalone formatting function after combining the
   * stored defaults with its per-call options.
   *
   * Freeze the returned object to prevent methods or configuration properties from being replaced.
   *
   * The satisfies operator verifies that the object implements the complete DateTimeFormatter
   * interface.
   */

  return Object.freeze({
    /*
     * Shared configuration
     *
     * Expose the stored defaults for inspection without allowing callers to modify them.
     */

    options: defaults,

    /*
     * Relative and friendly formatting
     *
     * Format timestamps using elapsed-time expressions or calendar-relative representations.
     */

    relative: (value: InstantInput, opts?: RelativeTimeOptions) =>
      formatRelativeTime(value, combine(defaults, opts)),

    relativeDate: (value: DateInput, opts?: RelativeDateOptions) =>
      formatRelativeDate(value, combine(defaults, opts)),

    friendly: (value: InstantInput, opts?: FriendlyTimeOptions) =>
      formatFriendlyTime(value, combine(defaults, opts)),

    /*
     * Date and time formatting
     *
     * Format individual calendar dates, clock times and combined date-time values.
     */

    date: (value: DateInput, opts?: DateFormatOptions) =>
      formatDate(value, combine(defaults, opts)),

    time: (value: TimeInput, opts?: TimeFormatOptions) =>
      formatTime(value, combine(defaults, opts)),

    dateTime: (value: DateTimeInput, opts?: DateTimeFormatOptions) =>
      formatDateTime(value, combine(defaults, opts)),

    /*
     * Range formatting
     *
     * Format pairs of dates, times or date-time values using locale-aware range formatting where
     * available.
     */

    dateRange: (start: DateInput, end: DateInput, opts?: DateFormatOptions) =>
      formatDateRange(start, end, combine(defaults, opts)),

    timeRange: (start: TimeInput, end: TimeInput, opts?: TimeFormatOptions) =>
      formatTimeRange(start, end, combine(defaults, opts)),

    dateTimeRange: (
      start: DateTimeInput,
      end: DateTimeInput,
      opts?: DateTimeFormatOptions,
    ) => formatDateTimeRange(start, end, combine(defaults, opts)),

    /*
     * Duration formatting
     *
     * Format localized duration units, clock-style elapsed time and remaining time until a
     * deadline.
     */

    duration: (value: DurationInput, opts?: DurationFormatOptions) =>
      formatDuration(value, combine(defaults, opts)),

    elapsedTime: (value: DurationInput, opts?: ElapsedTimeOptions) =>
      formatElapsedTime(value, combine(defaults, opts)),

    countdown: (value: InstantInput, opts?: CountdownOptions) =>
      formatCountdown(value, combine(defaults, opts)),

    /*
     * Calendar headings
     *
     * Format localized month-and-year labels and weekday names.
     */

    month: (value: DateInput, opts?: DateFormatOptions) =>
      formatMonth(value, combine(defaults, opts)),

    weekday: (value: DateInput, opts?: DateFormatOptions) =>
      formatWeekday(value, combine(defaults, opts)),

    /*
     * Time-zone formatting
     *
     * Resolve the time zone in the following order of precedence:
     *
     * 1. Explicit method argument.
     * 2. Per-call time-zone option.
     * 3. Stored formatter time zone.
     * 4. Library default time zone.
     *
     * Other formatting options, such as locale and display style, are combined using the ordinary
     * configuration merge.
     */

    timeZone: (zone?: string, opts?: TimeZoneFormatOptions) =>
      formatTimeZone(
        resolveZone(zone, opts, defaults),
        combine(defaults, opts),
      ),

    /*
     * UTC offset formatting
     *
     * Apply the same time-zone precedence rules as above, while also accepting an explicit numeric
     * offset in minutes.
     *
     * UTC offsets use a consistent technical representation rather than locale-specific formatting.
     * Consequently, shared locale, calendar and numbering-system options are not required.
     */

    utcOffset: (
      zoneOrMinutes?: string | number,
      opts?: UtcOffsetFormatOptions,
    ) => formatUtcOffset(resolveZone(zoneOrMinutes, opts, defaults), opts),

    /*
     * Calendar-related formatting
     *
     * Format ISO calendar weeks, Gregorian calendar quarters and completed age in years.
     */

    calendarWeek: (value: DateInput, opts?: CalendarWeekOptions) =>
      formatCalendarWeek(value, combine(defaults, opts)),

    quarter: (value: DateInput, opts?: QuarterFormatOptions) =>
      formatQuarter(value, combine(defaults, opts)),

    age: (value: DateInput, opts?: AgeFormatOptions) =>
      formatAge(value, combine(defaults, opts)),

    /*
     * Refresh-time estimation
     *
     * Estimate when a relative or friendly timestamp should next be reformatted using the
     * configured formatting policy.
     *
     * Applications remain responsible for creating timers, scheduling updates and managing their UI
     * lifecycle.
     */

    nextRefreshAt: (value: InstantInput, opts?: RefreshOptions) =>
      getNextRefreshAt(value, combine(defaults, opts)),
  } satisfies DateTimeFormatter);
}
