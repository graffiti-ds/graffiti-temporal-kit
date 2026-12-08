/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Defines the public types and configuration options for date, time, duration and relative-time
 * formatting.
 *
 * The library distinguishes between two kinds of date-time values:
 *
 * - Absolute values represent an exact moment on the timeline. Their displayed date and time depend
 *   on the configured time zone.
 *
 * - Floating values represent calendar dates or clock times without an associated time zone. Their
 *   calendar and clock fields are preserved during formatting.
 *
 * Structural interfaces provide compatibility with native Temporal objects and Temporal polyfills
 * without requiring either implementation as a runtime dependency.
 *
 * Formatting options combine native ECMAScript Intl configuration with library-specific formatting
 * and localization policies.
 */

/**
 * Represents an exact moment on the timeline.
 *
 * Compatible with native and polyfilled Temporal.Instant objects, as well as plain objects
 * containing the required timestamp.
 */
export interface TemporalInstantLike {
  /** Number of milliseconds since January 1, 1970, 00:00:00 UTC. */
  readonly epochMilliseconds: number;

  /** Optional object type tag used to identify Temporal objects. */
  readonly [Symbol.toStringTag]?: string;
}

/**
 * Represents an exact moment on the timeline with an associated time zone.
 *
 * Compatible with native and polyfilled Temporal.ZonedDateTime objects.
 *
 * The absolute timestamp identifies the moment in time. The formatter's configured time zone
 * determines how that moment is displayed.
 */
export interface TemporalZonedDateTimeLike extends TemporalInstantLike {
  /** Associated time-zone identifier, for example "Europe/Berlin". */
  readonly timeZoneId: string;
}

/**
 * Represents a calendar date without a time of day or time zone.
 *
 * Compatible with native and polyfilled Temporal.PlainDate objects and plain objects containing ISO
 * or Gregorian calendar fields.
 *
 * Calendar dates retain their original year, month and day during formatting, independently of the
 * configured time zone.
 */
export interface TemporalPlainDateLike {
  /** Extended Gregorian/ISO year (0 represents 1 BCE). */
  readonly year: number;

  /** Month of the year, from 1 to 12. */
  readonly month: number;

  /** Day of the month, within the valid range for that month. */
  readonly day: number;

  /** Calendar identifier, if supplied; only ISO 8601 and Gregorian are supported. */
  readonly calendarId?: string;

  /** Optional Gregorian era, which must agree with the extended year. */
  readonly era?: string;

  /** Optional year within the Gregorian era. */
  readonly eraYear?: number;

  /** Optional object type tag used to identify Temporal objects. */
  readonly [Symbol.toStringTag]?: string;
}

/**
 * Represents a clock time without a calendar date or time zone.
 *
 * Compatible with native and polyfilled Temporal.PlainTime objects and plain objects containing
 * clock fields.
 *
 * Clock times are preserved during formatting without applying a time-zone conversion.
 */
export interface TemporalPlainTimeLike {
  /** Hour of the day, from 0 to 23. */
  readonly hour: number;

  /** Minute of the hour, from 0 to 59. */
  readonly minute: number;

  /** Second of the minute, from 0 to 59. Defaults to 0. */
  readonly second?: number;

  /** Fractional second, from 0 to 999 milliseconds. Defaults to 0. */
  readonly millisecond?: number;

  /** Optional object type tag used to identify Temporal objects. */
  readonly [Symbol.toStringTag]?: string;
}

/**
 * Represents a calendar date and clock time without a time zone.
 *
 * Combines the fields of a plain date and a plain time. Compatible with native and polyfilled
 * Temporal.PlainDateTime objects.
 *
 * Unlike an instant, a plain date-time does not identify a unique moment on the timeline.
 */
export interface TemporalPlainDateTimeLike extends TemporalPlainDateLike, TemporalPlainTimeLike {}

/**
 * Input representing an exact moment on the timeline.
 *
 * Supported representations include:
 *
 * - JavaScript Date objects.
 * - Unix timestamps expressed in milliseconds.
 * - ISO date-time strings with Z or an explicit numeric UTC offset.
 * - Native or polyfilled Temporal.Instant objects.
 * - Native or polyfilled Temporal.ZonedDateTime objects.
 * - Compatible structural timestamp objects.
 *
 * Calendar dates and local date-time strings without an explicit offset are not valid instant
 * inputs.
 *
 * Examples:
 *
 * - new Date()
 * - 1796290200000
 * - "2026-12-03T11:30:00Z"
 * - "2026-12-03T12:30:00+01:00"
 */
export type InstantInput = Date | number | string | TemporalInstantLike | TemporalZonedDateTimeLike;

/**
 * Input representing a calendar date or a date with a time component.
 *
 * Accepts absolute timestamps, floating ISO date strings, local date-time strings and compatible
 * Temporal calendar objects.
 *
 * Absolute timestamps are displayed in the configured time zone. Floating values retain their
 * original calendar fields.
 *
 * Examples:
 *
 * - "2026-12-03"
 * - "2026-12-03T14:30:00"
 * - "2026-12-03T14:30:00Z"
 * - { year: 2026, month: 12, day: 3 }
 */
export type DateInput = InstantInput | TemporalPlainDateLike | TemporalPlainDateTimeLike;

/** Absolute or floating date-time; strings are validated at runtime. */
export type DateTimeInput = InstantInput | TemporalPlainDateTimeLike;

/** Native date and time style presets. */
export type DateTimeStyle = "full" | "long" | "medium" | "short";

/** Native compact or expanded unit display styles. */
export type DisplayStyle = "long" | "short" | "narrow";

/**
 * Input representing a clock time or a date-time with a clock component.
 *
 * Accepts absolute timestamps, standalone ISO clock strings, local date-time strings and compatible
 * Temporal clock objects.
 *
 * Absolute timestamps are displayed in the configured time zone. Floating values retain their
 * original clock fields.
 *
 * Examples:
 *
 * - "14:30"
 * - "14:30:25.123"
 * - "2026-12-03T14:30:00"
 * - { hour: 14, minute: 30 }
 */
export type TimeInput = InstantInput | TemporalPlainTimeLike | TemporalPlainDateTimeLike;

/**
 * Supported duration units, from calendar years to nanoseconds.
 *
 * Calendar units such as years and months have variable lengths. Smaller units can be used to
 * represent fixed elapsed durations.
 */
export type DurationUnit =
  | "years"
  | "months"
  | "weeks"
  | "days"
  | "hours"
  | "minutes"
  | "seconds"
  | "milliseconds"
  | "microseconds"
  | "nanoseconds";

/**
 * Represents a duration using named components.
 *
 * All fields are optional. Missing fields are treated as zero. Supplied values must be safe
 * integers, and all nonzero values must have the same sign.
 *
 * Examples:
 *
 * - { hours: 2, minutes: 15 }
 * - { days: 3 }
 * - { seconds: 1, milliseconds: 500 }
 * - { hours: -2, minutes: -15 }
 */
export type DurationFields = Partial<Record<DurationUnit, number>>;

/**
 * Input representing a duration rather than a point in time.
 *
 * A numeric value represents a duration in milliseconds.
 *
 * An object represents a duration using named units and may also be a native or polyfilled
 * Temporal.Duration object.
 */
export type DurationInput = number | DurationFields;

/**
 * Specifies the preferred locale for formatting.
 *
 * Accepts a single BCP 47 locale identifier or an ordered list of preferred locales.
 *
 * When a list is supplied, native Intl selects an appropriate supported locale according to its
 * locale negotiation rules.
 *
 * Examples:
 *
 * - "en-GB"
 * - "de-DE"
 * - "zh-Hant"
 * - ["pt-PT", "en-GB"]
 */
export type LocaleInput = string | readonly string[];

/**
 * Defines localized labels and separators used by the library in addition to native Intl
 * formatting.
 *
 * These translations cover expressions and composition patterns for which native Intl does not
 * provide a dedicated formatting API or where consistent standalone labels are required.
 *
 * Applications may override individual translations or provide translations for additional locales.
 */
export interface DateTimeTranslations {
  /** Label for a timestamp that has just occurred, such as "Just now". */
  justNow: string;

  /** Label for a timestamp in the immediate future, such as "In a moment". */
  inAMoment: string;

  /** Standalone label for the current calendar day, such as "Today". */
  today: string;

  /** Standalone label for the previous calendar day, such as "Yesterday". */
  yesterday: string;

  /** Standalone label for the following calendar day, such as "Tomorrow". */
  tomorrow: string;

  /** Separator inserted between separately formatted date and time values. */
  dateTimeSeparator: string;

  /** Localized label or prefix used when displaying a calendar week. */
  calendarWeek: string;

  /** Localized label or prefix used when displaying a calendar quarter. */
  quarter: string;

  /** Optional pattern containing {date} and {time}. */
  dateTimePattern?: string;
  /** Optional fallback range pattern containing {start} and {end}. */
  rangePattern?: string;
  /** Optional pattern containing {week}, {year} and optionally {label}. */
  calendarWeekPattern?: string;
  /** Optional pattern containing {quarter}, {year} and optionally {label}. */
  quarterPattern?: string;
}

/**
 * Collection of custom translations grouped by locale identifier.
 *
 * Each locale may provide a partial translation record. Only the labels that should override the
 * existing translations need to be supplied.
 *
 * Example:
 *
 * { "de-DE": { justNow: "Soeben" }, "en-GB": { justNow: "A moment ago" } }
 */
export type TranslationCatalog = Readonly<Record<string, Partial<DateTimeTranslations>>>;

/**
 * Common configuration shared by the library's formatting functions.
 *
 * These options determine the language, time zone, clock convention, display calendar, numbering
 * system and custom translations.
 *
 * Individual formatting functions extend this interface with options specific to their formatting
 * behavior.
 */
export interface FormatOptions {
  /**
   * Preferred locale or ordered locale fallback list.
   *
   * Defaults to "en-GB" rather than the host system's default locale.
   */
  locale?: LocaleInput;

  /**
   * Time zone used when displaying absolute timestamps.
   *
   * Accepts a time-zone identifier supported by the native Intl API, for example "Europe/Berlin" or
   * "America/New_York".
   *
   * Defaults to "UTC". Floating calendar and clock values are not converted to this time zone.
   */
  timeZone?: string;

  /**
   * Clock convention used for displaying hours.
   *
   * - h11: 12-hour clock, with hours from 0 to 11.
   * - h12: 12-hour clock, with hours from 1 to 12.
   * - h23: 24-hour clock, with hours from 0 to 23.
   * - h24: 24-hour clock, with hours from 1 to 24.
   *
   * Defaults to "h23".
   */
  hourCycle?: "h11" | "h12" | "h23" | "h24";

  /**
   * Calendar system used for displaying dates.
   *
   * Examples include "gregory", "buddhist", "japanese" and "islamic".
   *
   * If omitted, native Intl selects the locale's default calendar. This option affects presentation
   * rather than the library's internal Gregorian calendar calculations.
   */
  calendar?: string;

  /**
   * Numbering system used for displaying numeric values.
   *
   * Examples:
   *
   * - latn: Latin digits.
   * - arab: Arabic-Indic digits.
   * - deva: Devanagari digits.
   *
   * If omitted, native Intl selects the locale's default numbering system.
   */
  numberingSystem?: string;

  /**
   * Application-provided translations for library-specific labels and separators, grouped by
   * locale.
   */
  translations?: TranslationCatalog;
}

/**
 * Configuration for formatting calendar dates.
 *
 * Supports standard date-style presets and additional native Intl options for more detailed control
 * over the displayed fields.
 */
export interface DateFormatOptions extends FormatOptions {
  /**
   * Level of detail used when displaying a date.
   *
   * Illustrative English representations:
   *
   * - full: Thursday, 3 December 2026
   * - long: 3 December 2026
   * - medium: 3 Dec 2026
   * - short: 03/12/2026
   *
   * Exact representations depend on the locale and runtime.
   */
  style?: DateTimeStyle;

  /**
   * Additional native Intl.DateTimeFormat options.
   *
   * Allows callers to specify individual date or time fields, such as year, month, day, weekday or
   * fractional seconds.
   *
   * Configure the time zone, calendar, numbering system and hour cycle through the corresponding
   * shared options rather than through this nested options object. Use hourCycle instead of the
   * native hour12 option.
   */
  intl?: Intl.DateTimeFormatOptions;
}

/**
 * Configuration for formatting clock times.
 *
 * Reuses the native formatting options and style presets available for date formatting.
 *
 * The selected style determines the level of detail in the displayed time, such as whether seconds
 * or a time-zone name are included.
 */
export interface TimeFormatOptions extends DateFormatOptions {}

/**
 * Configuration for formatting combined dates and clock times.
 *
 * Separate date and time styles allow callers to control the level of detail of each portion
 * independently.
 */
export interface DateTimeFormatOptions extends DateFormatOptions {
  /** Date-specific display style, overriding the shared style option. */
  dateStyle?: DateTimeStyle;

  /** Time-specific display style, overriding the shared style option. */
  timeStyle?: DateTimeStyle;
}

/**
 * Thresholds for automatic relative-time unit selection.
 *
 * Each threshold determines when formatting switches from one elapsed-time unit to the next larger
 * unit.
 *
 * For example, a seconds threshold of 45 causes the formatter to switch from seconds to minutes at
 * 45 elapsed seconds.
 *
 * These thresholds apply to elapsed time rather than calendar dates.
 */
export interface RelativeThresholds {
  /** Switch from seconds to minutes at this elapsed second count. */
  seconds: number;

  /** Switch from minutes to hours at this elapsed minute count. */
  minutes: number;

  /** Switch from hours to days at this elapsed hour count. */
  hours: number;

  /** Switch from days to weeks at this elapsed day count. */
  days: number;

  /** Switch from weeks to months at this elapsed week count. */
  weeks: number;

  /** Switch from months to years at this approximate elapsed month count. */
  months: number;
}

/**
 * Units available for relative-time formatting.
 *
 * Unlike duration units, relative-time units use singular names to match the native
 * Intl.RelativeTimeFormat API.
 */
export type RelativeUnit = "second" | "minute" | "hour" | "day" | "week" | "month" | "year";

/**
 * Configuration for formatting elapsed time relative to a reference instant.
 *
 * Controls unit selection, rounding, numeric or natural-language wording, display style and
 * near-now expressions.
 *
 * Relative-time formatting measures elapsed time rather than the difference between local calendar
 * dates.
 */
export interface RelativeTimeOptions extends FormatOptions {
  /**
   * Reference instant against which the input is compared.
   *
   * Defaults to the current time. Providing an explicit reference makes formatting deterministic
   * and independently testable.
   */
  now?: InstantInput;

  /**
   * Unit used to express the elapsed time.
   *
   * Specify a particular unit to force its use, or select "auto" to choose an appropriate unit
   * using the configured thresholds.
   */
  unit?: RelativeUnit | "auto";

  /**
   * Determines whether natural-language expressions may be used.
   *
   * - always: Use numeric expressions, such as "1 day ago".
   * - auto: Allow natural expressions, such as "yesterday".
   *
   * Available natural-language expressions depend on the locale.
   */
  numeric?: "always" | "auto";

  /**
   * Level of detail used for relative-time expressions.
   *
   * The long, short and narrow styles are provided by native Intl.
   */
  style?: DisplayStyle;

  /**
   * Rounding strategy applied to the absolute elapsed unit count before restoring the past or
   * future sign.
   *
   * - round: Round to the nearest integer.
   * - floor: Round down.
   * - ceil: Round up.
   * - trunc: Discard the fractional portion.
   */
  rounding?: "round" | "floor" | "ceil" | "trunc";

  /**
   * Overrides for automatic relative-time unit thresholds.
   *
   * Only the thresholds that should differ from the library's defaults need to be supplied.
   */
  thresholds?: Partial<RelativeThresholds>;

  /**
   * Near-now threshold expressed in seconds.
   *
   * Allows timestamps close to the reference instant to be displayed using labels such as "Just
   * now" or "In a moment".
   *
   * Applies when numeric is "auto" and the selected unit is automatic or seconds.
   *
   * Defaults to 0, which disables near-now expressions.
   */
  justNowThreshold?: number;
}

/**
 * Configuration for calendar-relative date formatting.
 *
 * Calendar-relative formatting compares local calendar dates in the configured time zone instead of
 * measuring elapsed 24-hour periods.
 *
 * This allows a date to be identified as Today, Yesterday or Tomorrow even when a daylight saving
 * time transition changes the length of a calendar day.
 */
export interface RelativeDateOptions extends DateFormatOptions {
  /**
   * Reference instant used to determine the current calendar date.
   *
   * Defaults to the current time.
   */
  now?: InstantInput;
}

/**
 * Configuration for friendly timestamp formatting.
 *
 * Friendly timestamps automatically select a representation based on the calendar-day distance from
 * the reference instant.
 *
 * Typical representations include:
 *
 * - Today: "14:30"
 * - Yesterday: "Yesterday, 14:30"
 * - Nearby date: "Monday, 09:15"
 * - Other date: A formatted date and time.
 */
export interface FriendlyTimeOptions extends FormatOptions {
  /** Reference instant. Defaults to the current time. */
  now?: InstantInput;

  /**
   * Calendar-day window within which dates are displayed using their weekday name rather than a
   * complete calendar date.
   *
   * A weekday is used when the absolute calendar-day difference is smaller than the configured
   * value.
   *
   * Today, yesterday and tomorrow have their own representations.
   *
   * Accepts values from 2 to 31. Defaults to 7.
   */
  weekdayWindowDays?: number;

  /** Date display style used outside the nearby weekday window. */
  dateStyle?: DateTimeStyle;

  /** Display style used for the clock-time portion. */
  timeStyle?: DateTimeStyle;
}

/**
 * Configuration for localized duration formatting.
 *
 * Controls how duration units are displayed and how much detail is included in the resulting
 * representation.
 */
export interface DurationFormatOptions extends FormatOptions {
  /**
   * Display style used for duration units.
   *
   * Illustrative English representations:
   *
   * - long: 2 hours, 15 minutes
   * - short: 2 hr, 15 min
   * - narrow: 2h 15m
   *
   * Exact output depends on the locale and available Intl features.
   */
  style?: DisplayStyle;

  /**
   * Maximum number of nonzero duration units to display.
   *
   * For example, a value of 2 may display hours and minutes while omitting remaining seconds.
   *
   * Accepts values from 1 to 10. Defaults to 2.
   */
  maxUnits?: number;

  /**
   * Smallest duration unit to include in the result.
   *
   * Units smaller than the selected unit are discarded. When the resulting duration is zero, the
   * selected unit is used to represent that zero value.
   */
  smallestUnit?: DurationUnit;
}

/**
 * Configuration for formatting elapsed time as a clock-style sequence.
 *
 * Unlike ordinary time-of-day formatting, elapsed-time formatting represents a duration and allows
 * hours to exceed 23.
 *
 * Typical representations include "2:05", "2:15:00" and "125:30:45".
 */
export interface ElapsedTimeOptions extends FormatOptions {
  /**
   * Number of fractional-second digits to display.
   *
   * Accepts values from 0 to 3, corresponding to millisecond precision.
   */
  fractionalDigits?: 0 | 1 | 2 | 3;

  /**
   * Controls the display of elapsed hours.
   *
   * - auto: Omits zero hours and uses unpadded leading minutes, for example "2:05".
   * - numeric: Always displays unpadded hours, for example "0:02:05".
   * - 2-digit: Always displays hours with at least two digits, for example "00:02:05".
   *
   * Defaults to "auto". Hours are never truncated to two digits.
   */
  hours?: "auto" | "numeric" | "2-digit";
}

/**
 * Configuration for formatting the remaining duration until a deadline.
 *
 * Countdown formatting reuses localized duration formatting options and adds a reference instant
 * and an expired-deadline policy.
 *
 * The formatter calculates the remaining time but does not manage timers or automatically refresh
 * the displayed result.
 */
export interface CountdownOptions extends DurationFormatOptions {
  /** Reference instant. Defaults to the current time. */
  now?: InstantInput;

  /**
   * Determines how deadlines in the past are displayed.
   *
   * - zero: Display a zero duration.
   * - signed: Display a negative duration representing overdue time.
   *
   * Defaults to "zero".
   */
  expired?: "zero" | "signed";
}

/**
 * Configuration for displaying localized time-zone names.
 *
 * The displayed name may depend on the locale, requested display style and daylight saving time
 * rules at the reference instant.
 */
export interface TimeZoneFormatOptions extends FormatOptions {
  /**
   * Reference instant used to determine the applicable time-zone name.
   *
   * Defaults to the current time.
   */
  at?: InstantInput;

  /**
   * Native Intl time-zone name style.
   *
   * Typical representations include:
   *
   * - long: Central European Standard Time
   * - short: GMT+1
   * - longGeneric: Central European Time
   * - shortGeneric: CET
   * - longOffset: GMT+01:00
   * - shortOffset: GMT+1
   *
   * Actual representations and abbreviations depend on the locale and runtime.
   */
  style?: "long" | "short" | "longGeneric" | "shortGeneric" | "longOffset" | "shortOffset";
}

/**
 * Configuration for displaying an offset relative to UTC.
 *
 * UTC offsets for named time zones are determined at a specific instant because they may change
 * during daylight saving time transitions or historical time-zone changes.
 */
export interface UtcOffsetFormatOptions {
  /**
   * Time zone used when no explicit zone or numeric offset is supplied.
   *
   * Defaults to "UTC".
   */
  timeZone?: string;

  /**
   * Reference instant used to determine the applicable UTC offset.
   *
   * Defaults to the current time.
   */
  at?: InstantInput;
}

/**
 * Configuration for ISO calendar-week formatting.
 *
 * Calendar weeks follow ISO 8601 rules, independently of the locale's ordinary week-numbering
 * conventions.
 *
 * Weeks begin on Monday, and week 1 contains January 4. The associated ISO week-year may differ
 * from the calendar year.
 *
 * Shared formatting options control the localized presentation.
 */
export interface CalendarWeekOptions extends FormatOptions {}

/**
 * Configuration for calendar-quarter formatting.
 *
 * A Gregorian calendar year is divided into four quarters:
 *
 * - Q1: January through March.
 * - Q2: April through June.
 * - Q3: July through September.
 * - Q4: October through December.
 *
 * Shared formatting options control the localized presentation.
 */
export interface QuarterFormatOptions extends FormatOptions {}

/**
 * Configuration for formatting a person's completed age in years.
 *
 * Age is determined using calendar dates rather than dividing an elapsed duration by an assumed
 * number of days per year.
 */
export interface AgeFormatOptions extends FormatOptions {
  /** Reference instant used to calculate age. Defaults to the current time. */
  now?: InstantInput;

  /** Long, short or narrow display style for the localized age unit. */
  style?: DisplayStyle;
}

/**
 * Configuration for estimating when a relative or friendly timestamp should next be refreshed.
 *
 * These options should correspond to those used when formatting the displayed value so that the
 * estimate reflects its formatting policy.
 *
 * The library calculates a refresh instant but does not create timers or manage application
 * lifecycle events.
 */
export interface RefreshOptions extends RelativeTimeOptions {
  /**
   * Determines which formatting behavior is used to estimate the next display change.
   *
   * - relative: Elapsed relative-time formatting.
   * - friendly: Calendar-relative friendly timestamp formatting.
   */
  kind?: "relative" | "friendly";

  /**
   * Nearby weekday window used when estimating friendly timestamp refresh times.
   */
  weekdayWindowDays?: number;
}

/**
 * A configured formatter exposing the library's formatting functions through a single reusable
 * object.
 *
 * Created using createDateTimeFormatter(), the formatter stores common default options such as
 * locale, time zone and custom translations.
 *
 * Individual method calls can override these defaults without modifying the formatter's stored
 * configuration.
 *
 * @example
 * ```typescript
 * const formatter = createDateTimeFormatter({
 *   locale: "de-DE",
 *   timeZone: "Europe/Berlin"
 * });
 *
 * formatter.date("2026-12-03");
 * formatter.time("14:30");
 *
 * formatter.duration({
 *   hours: 2,
 *   minutes: 15
 * });
 * ```
 */
export interface DateTimeFormatter {
  /**
   * Read-only, explicitly configured defaults shared by the formatter's methods. Unspecified
   * settings use library defaults at formatting time.
   */
  readonly options: Readonly<FormatOptions>;

  /**
   * Formats elapsed time relative to a reference instant.
   *
   * Examples: "5 minutes ago", "in 3 days".
   */
  relative(value: InstantInput, options?: RelativeTimeOptions): string;

  /**
   * Formats a date using calendar-relative labels when appropriate.
   *
   * Examples: "Today", "Yesterday", "Tomorrow", or a regular date.
   *
   * Uses local calendar days rather than elapsed 24-hour periods.
   */
  relativeDate(value: DateInput, options?: RelativeDateOptions): string;

  /**
   * Formats a timestamp using a representation appropriate for its calendar-day distance from the
   * reference instant.
   *
   * Examples: "14:30", "Yesterday, 14:30", "Monday, 09:15".
   */
  friendly(value: InstantInput, options?: FriendlyTimeOptions): string;

  /**
   * Formats a calendar date.
   *
   * Example: "3 December 2026".
   */
  date(value: DateInput, options?: DateFormatOptions): string;

  /**
   * Formats a clock time.
   *
   * Example: "14:30:25".
   */
  time(value: TimeInput, options?: TimeFormatOptions): string;

  /**
   * Formats a value containing both a calendar date and a clock time.
   *
   * Example: "3 December 2026, 14:30".
   *
   * A plain calendar date without a time component is not accepted.
   */
  dateTime(value: DateTimeInput, options?: DateTimeFormatOptions): string;

  /**
   * Formats a range between two calendar dates.
   *
   * Example: "3–7 December 2026".
   *
   * Shared date components are combined where supported by the locale and runtime.
   */
  dateRange(start: DateInput, end: DateInput, options?: DateFormatOptions): string;

  /**
   * Formats a range between two clock times.
   *
   * Example: "08:00–16:30".
   *
   * Floating clock-time ranges may span midnight.
   */
  timeRange(start: TimeInput, end: TimeInput, options?: TimeFormatOptions): string;

  /**
   * Formats a range between two date-time values.
   *
   * Example: "3 December, 08:00–16:30".
   *
   * Shared date and time components are combined where possible.
   */
  dateTimeRange(start: DateTimeInput, end: DateTimeInput, options?: DateTimeFormatOptions): string;

  /**
   * Formats a duration using localized unit names.
   *
   * Example: "2 hours, 15 minutes".
   */
  duration(value: DurationInput, options?: DurationFormatOptions): string;

  /**
   * Formats a duration as a clock-style elapsed-time sequence.
   *
   * Examples: "2:05" and "2:15:00".
   *
   * Hours may exceed 23 because the value represents elapsed time rather than a time of day.
   */
  elapsedTime(value: DurationInput, options?: ElapsedTimeOptions): string;

  /**
   * Formats the remaining duration until an absolute target instant.
   *
   * Example: "2 days, 4 hours".
   */
  countdown(target: InstantInput, options?: CountdownOptions): string;

  /**
   * Formats the month and year of a calendar date.
   *
   * Example: "December 2026".
   */
  month(value: DateInput, options?: DateFormatOptions): string;

  /**
   * Formats the localized weekday name of a calendar date.
   *
   * Example: "Thursday".
   */
  weekday(value: DateInput, options?: DateFormatOptions): string;

  /**
   * Formats the localized display name of a time zone.
   *
   * Example: "Central European Time".
   *
   * If no explicit zone is supplied, the configured time zone is used.
   */
  timeZone(zone?: string, options?: TimeZoneFormatOptions): string;

  /**
   * Formats an offset relative to UTC.
   *
   * Accepts a time-zone identifier or a signed numeric offset expressed in minutes.
   *
   * Example: "UTC+01:00".
   *
   * For named time zones, the applicable offset is determined using the reference instant.
   */
  utcOffset(zoneOrMinutes?: string | number, options?: UtcOffsetFormatOptions): string;

  /**
   * Formats the ISO calendar week and its associated week-year.
   *
   * The week-year may differ from the ordinary calendar year near the beginning or end of a year.
   */
  calendarWeek(value: DateInput, options?: CalendarWeekOptions): string;

  /**
   * Formats the calendar quarter and year of a date.
   *
   * Example: "Q4 2026".
   */
  quarter(value: DateInput, options?: QuarterFormatOptions): string;

  /**
   * Formats completed age in years using calendar-date calculations.
   *
   * Example: "42 years".
   */
  age(birthDate: DateInput, options?: AgeFormatOptions): string;

  /**
   * Estimates the next instant at which a relative or friendly timestamp should be refreshed.
   *
   * Returns null if no suitable refresh instant can be determined.
   *
   * Does not create timers, observe DOM elements or automatically update displayed values.
   */
  nextRefreshAt(value: InstantInput, options?: RefreshOptions): Date | null;
}
