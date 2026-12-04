/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Provides localized relative-time, calendar-relative date and friendly timestamp formatting,
 * together with refresh-time estimation.
 *
 * The module distinguishes between two different concepts of relative time:
 *
 * - Elapsed time measures the difference between two absolute instants, using fixed-width units and
 *   configurable rounding strategies.
 *
 * - Calendar-relative time compares local calendar dates in the configured time zone, taking
 *   daylight saving time transitions into account.
 *
 * Native Intl.RelativeTimeFormat handles localized relative expressions. Library-specific
 * translation catalogs provide additional labels and composition patterns where appropriate.
 *
 * Refresh-time estimation helps applications determine when a displayed timestamp should be
 * reformatted. The module does not create timers or manage application lifecycle events.
 */

import type {
  DateInput,
  FriendlyTimeOptions,
  InstantInput,
  RefreshOptions,
  RelativeDateOptions,
  RelativeThresholds,
  RelativeTimeOptions,
  RelativeUnit,
} from "./types.js";
import { resolveDate, toInstantMs } from "./internal/input.js";
import {
  MILLISECONDS_PER_SECOND,
  MILLISECONDS_PER_MINUTE,
  MILLISECONDS_PER_HOUR,
  MILLISECONDS_PER_DAY,
  AVERAGE_DAYS_PER_GREGORIAN_MONTH,
  AVERAGE_DAYS_PER_GREGORIAN_YEAR,
  MAX_DATE_TIMESTAMP,
} from "./internal/constants.js";
import {
  calendarDifference,
  calendarParts,
  capitalize,
  nextMidnight,
} from "./internal/calendar.js";
import {
  composeDateTime,
  translationOverrides,
} from "./localization/translations.js";
import { relativeFormatter } from "./internal/intl.js";
import { formatDate, formatTime, formatWeekday } from "./date.js";

/*
 * Relative-time unit widths
 *
 * Each entry represents the number of milliseconds used to calculate an elapsed relative-time
 * value.
 *
 * Seconds, minutes, hours, days and weeks use fixed-width elapsed time definitions.
 *
 * Months and years use average Gregorian calendar lengths:
 *
 * - One year contains an average of 365.2425 days.
 * - One month contains an average of 30.436875 days.
 *
 * These approximations are appropriate for human-readable elapsed-time expressions but must not be
 * used for exact calendar arithmetic.
 */

const MILLISECONDS_PER_RELATIVE_UNIT: Record<RelativeUnit, number> = {
  second: MILLISECONDS_PER_SECOND,
  minute: MILLISECONDS_PER_MINUTE,
  hour: MILLISECONDS_PER_HOUR,
  day: MILLISECONDS_PER_DAY,
  week: 7 * MILLISECONDS_PER_DAY,
  month: AVERAGE_DAYS_PER_GREGORIAN_MONTH * MILLISECONDS_PER_DAY,
  year: AVERAGE_DAYS_PER_GREGORIAN_YEAR * MILLISECONDS_PER_DAY,
};

/*
 * Default relative-time thresholds
 *
 * Each threshold determines when automatic unit selection switches from the current unit to the
 * next larger unit.
 *
 * The default transitions are:
 *
 * - Seconds to minutes at 45 seconds.
 * - Minutes to hours at 45 minutes.
 * - Hours to days at 22 hours.
 * - Days to weeks at 7 days.
 * - Weeks to months at 4 weeks.
 * - Months to years at 12 average months.
 *
 * These boundaries favor compact, human-readable expressions rather than exact representations of
 * elapsed durations.
 *
 * Applications may override individual thresholds.
 */

const DEFAULT_RELATIVE_THRESHOLDS: RelativeThresholds = {
  seconds: 45,
  minutes: 45,
  hours: 22,
  days: 7,
  weeks: 4,
  months: 12,
};

/**
 * Selects an appropriate relative-time unit for an absolute elapsed duration.
 *
 * Evaluates the configured thresholds from the smallest unit to the largest. The first threshold
 * that has not been reached determines the selected unit.
 *
 * Years are used when all smaller-unit thresholds have been reached.
 *
 * The sign of the original duration does not influence unit selection.
 *
 * @param magnitude - Absolute elapsed duration in milliseconds.
 * @param thresholds - Threshold values for automatic unit selection.
 * @returns The selected relative-time unit.
 */
function selectRelativeUnit(
  magnitude: number,
  thresholds: RelativeThresholds,
): RelativeUnit {
  if (magnitude < thresholds.seconds * MILLISECONDS_PER_RELATIVE_UNIT.second)
    return "second";
  if (magnitude < thresholds.minutes * MILLISECONDS_PER_RELATIVE_UNIT.minute)
    return "minute";
  if (magnitude < thresholds.hours * MILLISECONDS_PER_RELATIVE_UNIT.hour)
    return "hour";
  if (magnitude < thresholds.days * MILLISECONDS_PER_RELATIVE_UNIT.day)
    return "day";
  if (magnitude < thresholds.weeks * MILLISECONDS_PER_RELATIVE_UNIT.week)
    return "week";
  if (magnitude < thresholds.months * MILLISECONDS_PER_RELATIVE_UNIT.month)
    return "month";

  return "year";
}

/**
 * Determines the relative-time unit to use for a signed difference.
 *
 * An explicitly configured unit takes precedence over automatic unit selection.
 *
 * When automatic selection is requested, caller-provided thresholds are merged with the library
 * defaults and validated before use.
 *
 * Every effective threshold must be a positive, finite number.
 *
 * @param diffMs - Signed difference between target and reference
 * instants, expressed in milliseconds.
 * @param options - Relative-time unit and threshold configuration.
 * @returns The explicitly configured or automatically selected unit.
 * @throws {RangeError} If an effective automatic threshold is not
 * positive and finite.
 */
function unitForDifference(
  diffMs: number,
  options: RelativeTimeOptions,
): RelativeUnit {
  /*
   * Explicit unit selection bypasses automatic threshold processing.
   */

  if (options.unit && options.unit !== "auto") {
    return options.unit;
  }

  /*
   * Combine the default thresholds with application-specific overrides and validate the resulting
   * configuration.
   */

  return selectRelativeUnit(Math.abs(diffMs), resolveThresholds(options));
}

/** Returns the effective automatic boundaries in ascending elapsed milliseconds. */
function thresholdBoundaries(thresholds: RelativeThresholds): number[] {
  const u = MILLISECONDS_PER_RELATIVE_UNIT;
  return [
    thresholds.seconds * u.second,
    thresholds.minutes * u.minute,
    thresholds.hours * u.hour,
    thresholds.days * u.day,
    thresholds.weeks * u.week,
    thresholds.months * u.month,
  ];
}

function resolveThresholds(options: RelativeTimeOptions): RelativeThresholds {
  const thresholds = { ...DEFAULT_RELATIVE_THRESHOLDS, ...options.thresholds };
  if (Object.values(thresholds).some((v) => !Number.isFinite(v) || v <= 0)) {
    throw new RangeError("Relative thresholds must be positive finite values");
  }
  const boundaries = thresholdBoundaries(thresholds);
  if (
    boundaries.some(
      (v, i) => !Number.isFinite(v) || (i > 0 && v <= boundaries[i - 1]!),
    )
  ) {
    throw new RangeError(
      "Relative threshold boundaries must be strictly ascending",
    );
  }
  return thresholds;
}

/** Validates the near-now threshold and returns its enabled width in milliseconds. */
function nearNowWidth(options: RelativeTimeOptions): number {
  const threshold = options.justNowThreshold ?? 0;
  if (
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    !Number.isFinite(threshold * MILLISECONDS_PER_SECOND)
  ) {
    throw new RangeError("justNowThreshold must be nonnegative and finite");
  }
  return options.numeric === "auto" &&
    (!options.unit || options.unit === "auto" || options.unit === "second")
    ? threshold * MILLISECONDS_PER_SECOND
    : 0;
}

/**
 * Applies the configured rounding strategy to a relative-time count.
 *
 * The caller normally supplies an absolute, nonnegative unit count. The original past or future
 * sign is restored after rounding.
 *
 * Available strategies:
 *
 * - round: Round to the nearest integer.
 * - floor: Round toward negative infinity.
 * - ceil: Round toward positive infinity.
 * - trunc: Discard the fractional portion.
 *
 * For nonnegative values, floor and trunc produce the same result.
 *
 * @param value - Relative-time unit count before rounding.
 * @param strategy - Rounding strategy. Defaults to "round".
 * @returns The rounded unit count.
 */
function roundRelativeCount(
  value: number,
  strategy: RelativeTimeOptions["rounding"],
): number {
  switch (strategy ?? "round") {
    case "round":
      return Math.round(value);

    case "floor":
      return Math.floor(value);

    case "ceil":
      return Math.ceil(value);

    case "trunc":
      return Math.trunc(value);
  }
}

/**
 * Formats an absolute instant relative to a reference instant.
 *
 * Typical representations include:
 *
 * - "5 minutes ago"
 * - "in 2 hours"
 * - "3 days ago"
 * - "Just now"
 * - "In a moment"
 *
 * The reference instant defaults to the current time. Supplying an explicit reference makes
 * formatting deterministic and testable.
 *
 * Automatic unit selection uses elapsed-time thresholds rather than calendar boundaries.
 *
 * The numeric option controls whether native natural-language expressions may be used.
 * Calendar-related expressions are restricted when they would misrepresent an elapsed-time value.
 *
 * Optional near-now expressions are supplied by the library's translation catalogs or
 * application-provided translations.
 *
 * @param value - Absolute target instant.
 * @param options - Locale, reference instant, unit selection,
 * rounding, thresholds and natural-language configuration.
 * @returns The localized relative-time expression.
 * @throws {RangeError} If automatic thresholds or justNowThreshold
 * contain invalid values.
 *
 * @example
 * ```typescript
 * formatRelativeTime("2026-12-03T11:55:00Z", {
 *   now: "2026-12-03T12:00:00Z",
 *   locale: "en-GB"
 * });
 * // "5 minutes ago"
 * ```
 *
 * @example
 * ```typescript
 * formatRelativeTime("2026-12-03T14:00:00Z", {
 *   now: "2026-12-03T12:00:00Z",
 *   locale: "en-GB"
 * });
 * // "in 2 hours"
 * ```
 *
 * @example
 * ```typescript
 * formatRelativeTime("2026-12-03T11:59:57Z", {
 *   now: "2026-12-03T12:00:00Z",
 *   numeric: "auto",
 *   justNowThreshold: 10
 * });
 * // "Just now"
 * ```
 */
export function formatRelativeTime(
  value: InstantInput,
  options: RelativeTimeOptions = {},
): string {
  /*
   * Normalize the target and reference instants.
   *
   * A positive difference represents a future instant. A negative difference represents a past
   * instant.
   */

  const target = toInstantMs(value);

  const now = options.now === undefined ? Date.now() : toInstantMs(options.now);

  const delta = target - now;

  /*
   * Validate the optional near-now threshold.
   *
   * A threshold of zero disables the special near-now expressions. The threshold is expressed in
   * seconds rather than milliseconds.
   */

  const near = nearNowWidth(options);
  const unit = unitForDifference(delta, options);

  /*
   * Near-now expressions
   *
   * Use a special localized expression when all of the following conditions are satisfied:
   *
   * - Natural-language formatting is enabled.
   * - Unit selection is automatic or explicitly uses seconds.
   * - The absolute difference is smaller than the configured threshold.
   *
   * Past and present instants use justNow. Future instants use inAMoment.
   *
   * If no matching library translation is available, delegate to native relative-time formatting
   * using a zero-second value.
   */

  if (Math.abs(delta) < near) {
    const phrase =
      translationOverrides(options)[delta > 0 ? "inAMoment" : "justNow"];

    return (
      phrase ?? relativeFormatter(options).format(delta > 0 ? 0 : -0, "second")
    );
  }

  /*
   * Determine the elapsed-time unit and count.
   *
   * Round the absolute count before restoring its original sign. This produces symmetric rounding
   * behavior for past and future relative-time expressions.
   */

  const count =
    roundRelativeCount(
      Math.abs(delta) / MILLISECONDS_PER_RELATIVE_UNIT[unit],
      options.rounding,
    ) * Math.sign(delta);

  /*
   * Determine whether natural-language expressions are appropriate.
   *
   * Numeric expressions are used by default.
   */

  let numeric = options.numeric ?? "always";

  /*
   * Calendar-relative day expressions
   *
   * Expressions such as "yesterday" and "tomorrow" describe local calendar relationships rather
   * than exact 24-hour durations.
   *
   * Allow natural day expressions only when the rounded elapsed-day count agrees with the actual
   * calendar-day difference.
   *
   * Otherwise, force numeric formatting to avoid misleading labels.
   */

  if (numeric === "auto" && unit === "day") {
    const calendarDelta = calendarDifference(
      { ms: target, kind: "instant" },
      { ms: now, kind: "instant" },
      options,
    );

    if (calendarDelta !== count) {
      numeric = "always";
    }
  }

  /*
   * Larger calendar-related units
   *
   * Expressions such as "last week", "next month" and "this year" depend on calendar boundaries.
   *
   * Since these units were selected using elapsed-time calculations, use numeric expressions rather
   * than imply a calendar relationship that has not been established.
   */

  if (
    numeric === "auto" &&
    (unit === "week" || unit === "month" || unit === "year")
  ) {
    numeric = "always";
  }

  /*
   * Delegate the final localized expression to native Intl.
   */

  return relativeFormatter({
    ...options,
    numeric,
  }).format(count, unit);
}

/**
 * Resolves a localized label for an adjacent calendar day.
 *
 * Supports the current day, the previous day and the following day.
 *
 * Library-specific translations and application-provided overrides take precedence over native Intl
 * expressions.
 *
 * If no matching translation is available, native relative-time formatting supplies the label. Its
 * first character is capitalized according to the effective locale.
 *
 * @param delta - Calendar-day difference: -1, 0 or 1.
 * @param options - Locale and translation configuration.
 * @returns A localized standalone calendar-day label.
 */
function relativeDayLabel(
  delta: -1 | 0 | 1,
  options: RelativeDateOptions,
): string {
  const label = delta < 0 ? "yesterday" : delta > 0 ? "tomorrow" : "today";

  return (
    translationOverrides(options)[label] ??
    capitalize(
      relativeFormatter({
        ...options,
        style: "long",
        numeric: "auto",
      }).format(delta, "day"),
      options,
    )
  );
}

/**
 * Formats a date using calendar-relative labels when appropriate.
 *
 * Unlike formatRelativeTime(), this function compares local calendar dates rather than measuring
 * elapsed milliseconds.
 *
 * The following representations are selected:
 *
 * - Current calendar day: Today.
 * - Previous calendar day: Yesterday.
 * - Following calendar day: Tomorrow.
 * - Any other date: Ordinary localized date formatting.
 *
 * Calendar comparisons respect the configured time zone and remain meaningful across daylight
 * saving time transitions.
 *
 * Both absolute timestamps and floating calendar dates are supported.
 *
 * @param value - Absolute or floating date input.
 * @param options - Locale, time zone, reference instant and date
 * display configuration.
 * @returns A localized relative-day label or ordinary date string.
 *
 * @example
 * ```typescript
 * formatRelativeDate("2026-12-02", {
 *   now: "2026-12-03T12:00:00Z",
 *   locale: "en-GB"
 * });
 * // "Yesterday"
 * ```
 *
 * @example
 * ```typescript
 * formatRelativeDate("2026-12-04", {
 *   now: "2026-12-03T12:00:00Z",
 *   locale: "de-DE"
 * });
 * // "Morgen"
 * ```
 */
export function formatRelativeDate(
  value: DateInput,
  options: RelativeDateOptions = {},
): string {
  const now = options.now === undefined ? Date.now() : toInstantMs(options.now);

  /*
   * Compare the input date with the reference calendar date.
   */

  const delta = calendarDifference(
    resolveDate(value),
    { ms: now, kind: "instant" },
    options,
  );

  /*
   * Use natural labels for the current and adjacent calendar days.
   */

  if (delta >= -1 && delta <= 1) {
    return relativeDayLabel(delta as -1 | 0 | 1, options);
  }

  /*
   * Use ordinary date formatting for all other dates.
   */

  return formatDate(value, options);
}

/**
 * Formats an absolute timestamp using a friendly, context-sensitive combination of date and clock
 * time.
 *
 * Intended for message timelines, notifications, activity feeds, document metadata and similar
 * user-interface scenarios.
 *
 * The representation depends on the target's calendar-day distance from the reference instant:
 *
 * - Today: Clock time only.
 * - Yesterday: Yesterday followed by the clock time.
 * - Tomorrow: Tomorrow followed by the clock time.
 * - Nearby dates: Weekday name followed by the clock time.
 * - Other dates in the current year: Abbreviated month, day and time.
 * - Dates in another year: Formatted date and clock time.
 *
 * The nearby weekday window defaults to seven calendar days. Its boundaries are configurable.
 *
 * Calendar comparisons use the configured time zone and are independent of elapsed 24-hour periods.
 *
 * @param value - Absolute target instant.
 * @param options - Locale, time zone, reference instant, nearby weekday
 * window and date-time display configuration.
 * @returns The localized friendly timestamp.
 * @throws {RangeError} If weekdayWindowDays is not an integer
 * between 2 and 31.
 *
 * @example
 * ```typescript
 * formatFriendlyTime("2026-12-03T14:30:00Z", {
 *   now: "2026-12-03T16:00:00Z",
 *   locale: "en-GB"
 * });
 * // "14:30"
 * ```
 *
 * @example
 * ```typescript
 * formatFriendlyTime("2026-12-02T14:30:00Z", {
 *   now: "2026-12-03T16:00:00Z",
 *   locale: "en-GB"
 * });
 * // "Yesterday, 14:30"
 * ```
 *
 * @example
 * ```typescript
 * formatFriendlyTime("2026-11-30T09:15:00Z", {
 *   now: "2026-12-03T16:00:00Z",
 *   locale: "en-GB"
 * });
 * // "Monday, 09:15"
 * ```
 */
export function formatFriendlyTime(
  value: InstantInput,
  options: FriendlyTimeOptions = {},
): string {
  /*
   * Normalize the target and reference instants.
   */

  const target = toInstantMs(value);

  const now = options.now === undefined ? Date.now() : toInstantMs(options.now);

  /*
   * Determine the calendar-day distance in the configured time zone.
   *
   * A negative difference represents a previous calendar day. A positive difference represents a
   * future calendar day.
   */

  const diff = calendarDifference(
    { ms: target, kind: "instant" },
    { ms: now, kind: "instant" },
    options,
  );

  /*
   * Validate the nearby weekday window.
   *
   * Weekday names are used only when the absolute calendar-day distance is strictly smaller than
   * the configured window.
   *
   * Today, yesterday and tomorrow have dedicated representations independently of this window.
   */

  const weekdayWindow = options.weekdayWindowDays ?? 7;

  if (
    !Number.isInteger(weekdayWindow) ||
    weekdayWindow < 2 ||
    weekdayWindow > 31
  ) {
    throw new RangeError("weekdayWindowDays must be an integer from 2 to 31");
  }

  /*
   * Format the clock-time portion.
   *
   * The short time style is used by default, typically displaying hours and minutes without
   * seconds.
   */

  const time = formatTime(value, {
    ...options,
    style: options.timeStyle ?? "short",
  });

  /*
   * Current calendar day
   *
   * Display only the clock time because an additional date label would normally be redundant.
   */

  if (diff === 0) {
    return time;
  }

  let date: string;

  /*
   * Adjacent calendar days
   *
   * Use localized standalone labels for yesterday and tomorrow.
   */

  if (diff === -1) {
    date = relativeDayLabel(-1, options);
  } else if (diff === 1) {
    date = relativeDayLabel(1, options);
  } else if (Math.abs(diff) < weekdayWindow) {
    /*
     * Nearby calendar days
     *
     * Use the complete localized weekday name.
     */

    date = formatWeekday(value, {
      ...options,
      style: "full",
    });
  } else {
    /*
     * More distant calendar days
     *
     * Determine whether the target and reference instants fall within the same Gregorian calendar
     * year.
     */

    const targetDate = calendarParts({ ms: target, kind: "instant" }, options);

    const referenceDate = calendarParts({ ms: now, kind: "instant" }, options);

    if (targetDate.year === referenceDate.year) {
      /*
       * Current calendar year
       *
       * Omit the year and display only the abbreviated month and calendar day using native
       * localized field ordering.
       */

      date = formatDate(value, {
        ...options,
        intl: {
          month: "short",
          day: "numeric",
        },
      });
    } else {
      /*
       * Another calendar year
       *
       * Include the complete date using the configured date style. The medium style provides a
       * compact default representation.
       */

      date = formatDate(value, {
        ...options,
        style: options.dateStyle ?? "medium",
      });
    }
  }

  /*
   * Combine the date and clock-time portions using the separator supplied by the effective
   * translation catalog.
   */

  return composeDateTime(date, time, options);
}

/**
 * Estimates when a relative or friendly timestamp should next be reformatted.
 *
 * Applications can use this function to schedule efficient updates instead of refreshing every
 * displayed timestamp at a fixed interval.
 *
 * Two refresh modes are supported:
 *
 * - relative: Estimates the next relevant elapsed-time boundary, considering rounding, unit
 *   selection, near-now expressions and calendar-related natural-language formatting.
 *
 * - friendly: Returns the next local midnight, when a friendly timestamp may need to switch to
 *   another representation.
 *
 * The returned instant is a scheduling hint. A formatting boundary does not necessarily produce a
 * visible text change because translations or native formatting may hide the difference.
 *
 * This function does not create timers, observe DOM elements or manage application lifecycle
 * events.
 *
 * @param value - Absolute target instant.
 * @param options - Reference instant, refresh mode and corresponding
 * relative or friendly formatting configuration.
 * @returns The estimated next refresh instant, or null when no
 * suitable future instant can be determined.
 *
 * @example
 * ```typescript
 * const options = {
 *   locale: "en-GB",
 *   now: "2026-12-03T12:00:00Z"
 * };
 *
 * const timestamp = "2026-12-03T11:55:00Z";
 *
 * const text = formatRelativeTime(timestamp, options);
 * const refreshAt = getNextRefreshAt(timestamp, options);
 * ```
 */
export function getNextRefreshAt(
  value: InstantInput,
  options: RefreshOptions = {},
): Date | null {
  const now = options.now === undefined ? Date.now() : toInstantMs(options.now);

  /*
   * Friendly timestamp refresh
   *
   * Friendly representations depend on the relationship between the target calendar date and the
   * current calendar date.
   *
   * Validate the formatting configuration and schedule the next possible representation change at
   * local midnight.
   *
   * The calendar helper accounts for time-zone rules rather than assuming that every calendar day
   * lasts exactly 24 hours.
   */

  if (options.kind === "friendly") {
    formatFriendlyTime(value, {
      ...options,
      now,
    });

    const ms = nextMidnight(now, options);

    return ms === null ? null : new Date(ms);
  }

  const target = toInstantMs(value);
  const original = formatRelativeTime(value, { ...options, now });
  const candidates = collectRefreshCandidates(target, now, options);
  return evaluateRefreshCandidates(value, options, original, candidates);
}

/** Add integer-millisecond instants on both sides of a rounding boundary. */
function addBoundary(
  target: number,
  delta: number,
  distance: number,
  add: (time: number) => void,
): void {
  const time = delta > 0 ? target - distance : target + distance;
  add(Math.ceil(time));
  add(Math.floor(time) + 1);
}

/** Collect relevant elapsed-time, sign, near-now and calendar boundaries. */
function collectRefreshCandidates(
  target: number,
  now: number,
  options: RefreshOptions,
): number[] {
  const delta = target - now;
  const magnitude = Math.abs(delta);
  const unit = unitForDifference(delta, options);
  const width = MILLISECONDS_PER_RELATIVE_UNIT[unit];
  const near = nearNowWidth(options);
  const candidates: number[] = [];
  const add = (time: number) => {
    if (Number.isFinite(time) && time > now && time <= MAX_DATE_TIMESTAMP)
      candidates.push(time);
  };
  const boundary = (distance: number) =>
    addBoundary(target, delta, distance, add);
  if (near > 0 && magnitude < near) {
    // Future near-now wording changes at the target; past wording expires at the threshold.
    add(delta > 0 ? target : Math.ceil(target + near));
    return candidates;
  }
  addRoundingBoundaries(magnitude, width, options.rounding, boundary);
  if (!options.unit || options.unit === "auto") {
    for (const distance of thresholdBoundaries(resolveThresholds(options)))
      boundary(distance);
  }
  if (near > 0) boundary(near);
  if (delta >= 0) {
    add(target);
    add(target + 1);
  }
  if (options.numeric === "auto" && unit === "day") {
    // Calendar boundaries can change natural labels independently of elapsed time.
    const midnight = nextMidnight(now, options);
    if (midnight !== null) add(midnight);
    // Preserve a conservative wake-up even if this boundary is hidden by a translation.
    return candidates.length ? [Math.min(...candidates)] : [];
  }
  return candidates;
}

/** Collect nearby half-unit or whole-unit rounding transitions. */
function addRoundingBoundaries(
  magnitude: number,
  width: number,
  rounding: RelativeTimeOptions["rounding"],
  add: (distance: number) => void,
): void {
  const offset = (rounding ?? "round") === "round" ? 0.5 : 0;
  const n = Math.floor(magnitude / width - offset);
  for (let i = -1; i <= 2; i++) add((n + i + offset) * width);
}

/** Return the first visible change, or the earliest conservative wake-up. */
function evaluateRefreshCandidates(
  value: InstantInput,
  options: RefreshOptions,
  original: string,
  candidates: number[],
): Date | null {
  const ordered = [...new Set(candidates)].sort((a, b) => a - b);
  for (const candidate of ordered) {
    if (formatRelativeTime(value, { ...options, now: candidate }) !== original)
      return new Date(candidate);
  }
  return ordered.length ? new Date(ordered[0]!) : null;
}
