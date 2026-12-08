/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Provides localized formatting functions for durations, elapsed clock times and countdowns to
 * absolute deadlines.
 *
 * The module distinguishes between two kinds of duration units:
 *
 * - Calendar units, such as years and months, whose length depends on a reference calendar date.
 *
 * - Fixed-width units, such as days, hours, minutes and seconds, which can be converted into exact
 *   elapsed-time values.
 *
 * Fixed-width duration calculations use BigInt arithmetic at nanosecond precision to avoid
 * floating-point rounding errors and intermediate integer overflow.
 *
 * Native Intl.DurationFormat is preferred when available. A localized fallback based on
 * Intl.NumberFormat and Intl.ListFormat is provided for runtimes without native duration
 * formatting.
 *
 * All formatting operations are independent of timers and application lifecycle management.
 */

import {
  MILLISECONDS_PER_SECOND,
  MILLISECONDS_PER_MINUTE,
  MILLISECONDS_PER_HOUR,
  NANOSECONDS_PER_MICROSECOND,
  NANOSECONDS_PER_MILLISECOND,
  NANOSECONDS_PER_SECOND,
  NANOSECONDS_PER_MINUTE,
  NANOSECONDS_PER_HOUR,
  NANOSECONDS_PER_DAY,
  NANOSECONDS_PER_WEEK,
  MAX_DURATION_NANOSECONDS
} from "./internal/constants.js";
import type {
  CountdownOptions,
  DurationFields,
  DurationFormatOptions,
  DurationInput,
  DurationUnit,
  ElapsedTimeOptions,
  InstantInput
} from "./types.js";
import { durationFields, durationKeys, toInstantMs } from "./internal/input.js";
import { durationFormatter, listFormatter, numberFormatter } from "./internal/intl.js";

/*
 * Fixed-width duration conversion factors
 *
 * Each entry represents the number of nanoseconds in one unit. BigInt literals preserve exact
 * integer precision during conversion and arithmetic operations.
 *
 * Years and months are intentionally excluded because their lengths cannot be determined without a
 * reference calendar date.
 *
 * Weeks and days represent fixed elapsed-time units of seven days and 24 hours respectively,
 * independently of time-zone transitions.
 */

const NANOSECONDS_PER_UNIT: Partial<Record<DurationUnit, bigint>> = {
  weeks: NANOSECONDS_PER_WEEK,
  days: NANOSECONDS_PER_DAY,
  hours: NANOSECONDS_PER_HOUR,
  minutes: NANOSECONDS_PER_MINUTE,
  seconds: NANOSECONDS_PER_SECOND,
  milliseconds: NANOSECONDS_PER_MILLISECOND,
  microseconds: NANOSECONDS_PER_MICROSECOND,
  nanoseconds: 1n
};

/**
 * Determines whether a normalized duration is negative.
 *
 * Duration validation ensures that all nonzero fields have the same sign. Consequently, checking
 * whether any field is negative is sufficient to determine the sign of the complete duration.
 *
 * A zero duration is considered nonnegative.
 *
 * @param fields - Complete duration record containing every unit.
 * @returns True if at least one duration field is negative.
 */
function isNegative(fields: Required<DurationFields>): boolean {
  return durationKeys.some((key) => fields[key] < 0);
}

/**
 * Normalizes duration components into a consistent representation.
 *
 * Accepts numeric millisecond values, duration records and compatible Temporal.Duration objects.
 *
 * Years, months and weeks remain in their original fields. Units from days through nanoseconds are
 * converted to a common nanosecond value and redistributed into normalized components.
 *
 * For example:
 *
 * - 90 minutes becomes 1 hour and 30 minutes.
 * - 25 hours becomes 1 day and 1 hour.
 * - 1,500 milliseconds becomes 1 second and 500 milliseconds.
 *
 * Calendar months and years are not converted because their lengths depend on a reference date.
 * Weeks are preserved as a distinct duration component rather than being combined with days.
 *
 * The original duration sign is preserved during normalization. The supplied input is not modified.
 *
 * @param value - Milliseconds, a duration record or a Temporal duration.
 * @returns A normalized duration record containing every supported unit.
 * @throws {RangeError} If the fixed-width subtotal exceeds the
 * supported safe millisecond range, including weeks.
 */
function normalizeDuration(value: DurationInput): Required<DurationFields> {
  const fields = durationFields(value);
  const result = { ...fields };
  const sign = isNegative(fields) ? -1 : 1;

  /*
   * Select the units participating in normalization.
   *
   * Years, months and weeks remain unchanged. The remaining units are converted to a common
   * fixed-width representation.
   */

  const subtotal = ["days", "hours", "minutes", "seconds", "milliseconds", "microseconds", "nanoseconds"] as const;

  /*
   * Calculate the absolute duration in nanoseconds.
   *
   * Working with absolute values simplifies integer division and remainder calculations. The
   * original sign is restored when writing the normalized fields.
   */

  let remaining = subtotal.reduce((sum, key) => sum + BigInt(Math.abs(fields[key])) * NANOSECONDS_PER_UNIT[key]!, 0n);

  /*
   * Reject durations outside the supported numeric range before converting normalized components
   * back to numbers.
   */

  if (remaining + BigInt(Math.abs(fields.weeks)) * NANOSECONDS_PER_WEEK > MAX_DURATION_NANOSECONDS) {
    throw new RangeError("Duration exceeds supported safe millisecond range");
  }

  /*
   * Redistribute the duration from the largest to the smallest unit.
   *
   * Integer division determines the number of complete units. The remainder is passed to the next
   * smaller unit.
   */

  for (const key of subtotal) {
    const factor = NANOSECONDS_PER_UNIT[key]!;

    result[key] = Number(remaining / factor) * sign;
    remaining %= factor;
  }

  return result;
}

/**
 * Selects the normalized duration components to include in the output.
 *
 * Two independent options control the amount of displayed detail:
 *
 * - maxUnits limits the number of nonzero units.
 * - smallestUnit excludes units smaller than the selected unit.
 *
 * Units are processed from largest to smallest. Zero-valued fields do not count toward the maximum
 * number of displayed units.
 *
 * Omitted units are discarded rather than rounded into larger units.
 *
 * For example, a duration of 2 hours, 15 minutes and 30 seconds with maxUnits set to 2 is displayed
 * using hours and minutes only.
 *
 * @param value - Milliseconds, a duration record or a Temporal duration.
 * @param options - Duration unit selection and display configuration.
 * @returns A complete duration record with excluded units set to zero.
 * @throws {RangeError} If maxUnits or smallestUnit is invalid.
 */
function selectDurationUnits(value: DurationInput, options: DurationFormatOptions): Required<DurationFields> {
  const fields = normalizeDuration(value);

  /*
   * Validate the maximum number of displayed units.
   *
   * The default is two nonzero units, providing a compact duration representation suitable for
   * common user-interface scenarios.
   */

  const maxUnits = options.maxUnits ?? 2;

  if (!Number.isInteger(maxUnits) || maxUnits < 1 || maxUnits > 10) {
    throw new RangeError("maxUnits must be from 1 to 10");
  }

  /*
   * Determine the smallest permitted duration unit.
   *
   * The durationKeys array is ordered from the largest to the smallest supported unit.
   *
   * If no minimum unit is configured, nanosecond precision remains available.
   */

  const smallest = options.smallestUnit ? durationKeys.indexOf(options.smallestUnit) : durationKeys.length - 1;

  if (smallest < 0) {
    throw new RangeError("Invalid smallestUnit");
  }

  /*
   * Keep only the permitted nonzero units.
   *
   * Clear fields below the minimum unit or beyond the maximum number of displayed components.
   */

  let used = 0;

  for (let i = 0; i < durationKeys.length; i++) {
    const key = durationKeys[i]!;

    if (i > smallest || fields[key] === 0 || used >= maxUnits) {
      fields[key] = 0;
    } else {
      used++;
    }
  }

  return fields;
}

/*
 * Native unit identifiers
 *
 * Duration records use plural property names, while Intl.NumberFormat expects singular unit
 * identifiers when formatting individual values.
 *
 * This mapping translates between the two representations.
 */

const SINGULAR_UNIT_NAMES: Record<DurationUnit, string> = {
  years: "year",
  months: "month",
  weeks: "week",
  days: "day",
  hours: "hour",
  minutes: "minute",
  seconds: "second",
  milliseconds: "millisecond",
  microseconds: "microsecond",
  nanoseconds: "nanosecond"
};

/**
 * Formats a duration using localized numeric values and unit names.
 *
 * Supports long, short and narrow display styles, as well as configurable limits on the displayed
 * duration components.
 *
 * Native Intl.DurationFormat is preferred when supported by the current runtime and the selected
 * duration contains nonzero units.
 *
 * Otherwise, individual units are formatted with Intl.NumberFormat and combined using
 * Intl.ListFormat.
 *
 * The fallback preserves localized digits, unit names, pluralization and list separators. Its exact
 * representation may differ from native duration formatting.
 *
 * Zero durations are formatted separately to ensure that the requested minimum unit is displayed
 * consistently.
 *
 * @param value - Milliseconds, a duration record or a Temporal duration.
 * @param options - Locale, numbering system, display style and unit limits.
 * @returns The localized duration string.
 * @throws {RangeError} If duration fields or unit limits are invalid.
 *
 * @example
 * ```typescript
 * formatDuration({
 *   hours: 2,
 *   minutes: 15
 * });
 * // "2 hours, 15 minutes"
 * ```
 *
 * @example
 * ```typescript
 * formatDuration(5_400_000, {
 *   locale: "de-DE",
 *   style: "long"
 * });
 * // A localized representation of 1 hour and 30 minutes
 * ```
 *
 * @example
 * ```typescript
 * formatDuration({
 *   hours: 2,
 *   minutes: 15,
 *   seconds: 30
 * }, {
 *   maxUnits: 1
 * });
 * // "2 hours"
 * ```
 */
export function formatDuration(value: DurationInput, options: DurationFormatOptions = {}): string {
  /*
   * Normalize the duration and select the components permitted by the formatting configuration.
   */

  const duration = selectDurationUnits(value, options);
  const style = options.style ?? "long";

  /*
   * Native duration formatting
   *
   * Prefer the dedicated Intl.DurationFormat API when available. Zero durations are handled by the
   * fallback to ensure that the desired zero unit is displayed.
   */

  const native = durationFormatter(options, style);

  if (native && durationKeys.some((unit) => duration[unit] !== 0)) {
    return native.format(duration);
  }

  /*
   * Localized fallback
   *
   * Format each nonzero duration component independently using a localized number and its
   * associated unit name.
   *
   * Format absolute component values so that negative durations receive only one leading minus sign
   * rather than a separate minus sign for every displayed component.
   */

  const sign = isNegative(duration);
  const parts: string[] = [];

  for (const unit of durationKeys) {
    if (!duration[unit]) {
      continue;
    }

    parts.push(
      numberFormatter(options, {
        style: "unit",
        unit: SINGULAR_UNIT_NAMES[unit],
        unitDisplay: style
      }).format(Math.abs(duration[unit]))
    );
  }

  /*
   * Zero duration
   *
   * If all duration components are zero or have been excluded, display zero in the configured
   * smallest unit.
   *
   * Seconds are used when no explicit smallest unit is configured.
   */

  if (parts.length === 0) {
    const unit = options.smallestUnit ?? "seconds";

    parts.push(
      numberFormatter(options, {
        style: "unit",
        unit: SINGULAR_UNIT_NAMES[unit],
        unitDisplay: style
      }).format(0)
    );
  }

  /*
   * Combine the individual units using locale-specific list formatting and restore the negative
   * duration sign.
   */

  const text = listFormatter(options, style).format(parts);
  return sign ? withNegativeSign(text, options) : text;
}

/**
 * Converts a fixed-width duration into a signed integer nanosecond value.
 *
 * All supplied duration components are converted into nanoseconds and added together using exact
 * BigInt arithmetic.
 *
 * Unlike normalizeDuration(), this function also converts weeks into their fixed-width elapsed-time
 * equivalent.
 *
 * Calendar years and months cannot be converted because their lengths depend on a reference
 * calendar date. Nonzero values for these units are therefore rejected.
 *
 * This helper is used when formatting an elapsed clock time rather than a collection of independent
 * duration components.
 *
 * @param value - Milliseconds, a duration record or a Temporal duration.
 * @returns The signed total duration in nanoseconds.
 * @throws {RangeError} If calendar units are nonzero or the total
 * exceeds the supported safe numeric range.
 */
function toDurationNanoseconds(value: DurationInput): bigint {
  const fields = durationFields(value);

  /*
   * Reject calendar units that cannot be converted into a fixed elapsed duration without additional
   * calendar information.
   */

  if (fields.years !== 0 || fields.months !== 0) {
    throw new RangeError("Calendar months/years cannot be converted to an elapsed duration without a reference date");
  }

  /*
   * Convert every fixed-width duration field into nanoseconds and accumulate the signed total.
   */

  const sum = durationKeys.reduce(
    (result, key) => result + BigInt(fields[key]) * (NANOSECONDS_PER_UNIT[key] ?? 0n),
    0n
  );

  /*
   * Enforce the supported range for both positive and negative elapsed durations.
   */

  if (sum > MAX_DURATION_NANOSECONDS || sum < -MAX_DURATION_NANOSECONDS) {
    throw new RangeError("Elapsed duration exceeds the safe numeric range");
  }

  return sum;
}

/**
 * Formats a fixed-width duration as an elapsed clock-time sequence.
 *
 * The result uses a clock-style representation with optional fractional seconds:
 *
 * - auto (default): m:ss below one hour, h:mm:ss otherwise.
 * - numeric: h:mm:ss, including zero hours.
 * - 2-digit: hh:mm:ss, with at least two hour digits.
 *
 * Unlike ordinary clock-time formatting, hours are not limited to the range from 0 to 23. Long
 * durations therefore retain their complete elapsed hour count.
 *
 * Numeric digits and the fractional-second separator follow the configured locale and numbering
 * system.
 *
 * The colon separator is consistent across locales. Negative durations use localized sign affixes.
 *
 * Fractional seconds are truncated rather than rounded. Submillisecond precision is discarded.
 *
 * @param value - A fixed-width duration.
 * @param options - Locale, numbering system, fractional precision and hours display policy.
 * @returns The signed elapsed clock-time string.
 * @throws {RangeError} If fractionalDigits or hours is invalid, or the duration cannot be
 * represented as fixed elapsed time.
 *
 * @example
 * ```typescript
 * formatElapsedTime({
 *   hours: 2,
 *   minutes: 15,
 *   seconds: 30
 * });
 * // "2:15:30"
 * ```
 *
 * @example
 * ```typescript
 * formatElapsedTime({
 *   days: 2,
 *   hours: 3
 * });
 * // "51:00:00"
 * ```
 *
 * @example
 * ```typescript
 * formatElapsedTime(3_723_456, {
 *   fractionalDigits: 3
 * });
 * // "1:02:03.456"
 * ```
 *
 * @example
 * ```typescript
 * formatElapsedTime(125_000);
 * // "2:05"
 * formatElapsedTime(125_000, { hours: "numeric" });
 * // "0:02:05"
 * formatElapsedTime(125_000, { hours: "2-digit" });
 * // "00:02:05"
 * ```
 */
export function formatElapsedTime(value: DurationInput, options: ElapsedTimeOptions = {}): string {
  /*
   * Validate the requested fractional-second precision and hours display policy.
   *
   * Elapsed clock formatting supports up to three decimal places, corresponding to millisecond
   * precision.
   */

  const digits = options.fractionalDigits ?? 0;
  const hoursStyle = options.hours ?? "auto";

  if (![0, 1, 2, 3].includes(digits)) {
    throw new RangeError("fractionalDigits must be 0..3");
  }
  if (hoursStyle !== "auto" && hoursStyle !== "numeric" && hoursStyle !== "2-digit") {
    throw new RangeError('hours must be "auto", "numeric" or "2-digit"');
  }

  /*
   * Convert the duration to an absolute millisecond value.
   *
   * Integer division discards microseconds and nanoseconds without introducing floating-point
   * rounding errors.
   *
   * The original sign is retained separately for the final output.
   */

  const ns = toDurationNanoseconds(value);
  const absolute = ns < 0n ? -ns : ns;
  const truncated = absolute / NANOSECONDS_PER_MILLISECOND;

  /*
   * Extract complete hours, remaining minutes and remaining seconds.
   *
   * Hours are intentionally not reduced modulo 24 because the result represents elapsed time rather
   * than a time of day.
   */

  const hours = Number(truncated / BigInt(MILLISECONDS_PER_HOUR));
  const minutes = Number((truncated % BigInt(MILLISECONDS_PER_HOUR)) / BigInt(MILLISECONDS_PER_MINUTE));
  const seconds = Number((truncated % BigInt(MILLISECONDS_PER_MINUTE)) / BigInt(MILLISECONDS_PER_SECOND));

  /*
   * Localized numeric formatting
   *
   * Use native Intl number formatting to apply the selected numbering system and minimum field
   * width.
   *
   * Digit grouping is disabled because clock components must not contain thousands separators.
   */

  const number = (n: number, width: number) =>
    numberFormatter(options, {
      minimumIntegerDigits: width,
      useGrouping: false
    }).format(n);

  /*
   * Determine the locale-specific decimal separator.
   *
   * Extract it from a formatted fractional number rather than assuming that every locale uses a
   * decimal point.
   *
   * No separator is needed when fractional digits are disabled.
   */

  const decimal = digits
    ? (numberFormatter(options, {})
        .formatToParts(1.1)
        .find((part) => part.type === "decimal")?.value ?? ".")
    : "";

  /*
   * Format the fractional-second component.
   *
   * Extract the remaining milliseconds and truncate them to the requested number of decimal places.
   *
   * Pad the component to the exact requested width.
   */

  const fraction = digits
    ? `${decimal}${number(Number((truncated % BigInt(MILLISECONDS_PER_SECOND)) / BigInt(MILLISECONDS_PER_SECOND / 10 ** digits)), digits)}`
    : "";

  /*
   * Assemble the final elapsed clock representation.
   *
   * Omit zero hours in auto mode and leave the leading minutes unpadded. Otherwise, pad minutes
   * to two digits and hours according to the selected policy. Seconds always have two digits.
   * Negative durations receive localized sign affixes.
   */

  const includeHours = hoursStyle !== "auto" || hours > 0;
  const fields = includeHours
    ? [number(hours, hoursStyle === "2-digit" ? 2 : 1), number(minutes, 2), number(seconds, 2)]
    : [number(minutes, 1), number(seconds, 2)];
  const text = `${fields.join(":")}${fraction}`;
  const visibleMagnitude = truncated / BigInt(MILLISECONDS_PER_SECOND / 10 ** digits);
  return ns < 0n && visibleMagnitude !== 0n ? withNegativeSign(text, options) : text;
}

/**
 * Formats the remaining duration until an absolute target instant.
 *
 * The remaining time is calculated by subtracting a reference instant from the supplied target
 * instant.
 *
 * The reference defaults to the current time. Supplying an explicit now value makes the calculation
 * deterministic and allows it to be reproduced in automated tests.
 *
 * Two policies are available for expired deadlines:
 *
 * - zero: Clamp negative remaining durations to zero.
 * - signed: Preserve negative durations to indicate overdue time.
 *
 * The resulting duration is passed to formatDuration(), so all localized duration styles and unit
 * selection options are available.
 *
 * This function performs a single calculation. It does not create timers or automatically update
 * the returned value.
 *
 * @param target - Absolute target instant representing the deadline.
 * @param options - Reference instant, expired-deadline policy
 * and duration formatting configuration.
 * @returns The localized remaining or overdue duration.
 * @throws {RangeError} If the target, reference instant or resulting
 * duration is outside the supported range.
 *
 * @example
 * ```typescript
 * formatCountdown("2026-12-03T15:00:00Z", {
 *   now: "2026-12-03T12:30:00Z"
 * });
 * // "2 hours, 30 minutes"
 * ```
 *
 * @example
 * ```typescript
 * formatCountdown("2026-12-03T12:00:00Z", {
 *   now: "2026-12-03T13:00:00Z",
 *   expired: "signed"
 * });
 * // A localized representation of negative one hour
 * ```
 */
export function formatCountdown(target: InstantInput, options: CountdownOptions = {}): string {
  /*
   * Calculate the signed difference between the target and reference instants in milliseconds.
   */

  const diff = toInstantMs(target) - (options.now === undefined ? Date.now() : toInstantMs(options.now));

  /*
   * Apply the expired-deadline policy.
   *
   * Signed mode preserves overdue durations. The default mode prevents the countdown from
   * displaying a negative value.
   */

  const ms = options.expired === "signed" ? diff : Math.max(0, diff);

  /*
   * Delegate localization and unit selection to the common duration formatter.
   */

  return formatDuration(ms, options);
}

/** Applies the locale's negative-number affixes, including directional marks. */
function withNegativeSign(text: string, options: ElapsedTimeOptions): string {
  const parts = numberFormatter(options, { useGrouping: false }).formatToParts(-1);
  const integer = parts.findIndex((part) => part.type === "integer");
  if (integer < 0) return `−${text}`;
  return (
    parts
      .slice(0, integer)
      .map((part) => part.value)
      .join("") +
    text +
    parts
      .slice(integer + 1)
      .map((part) => part.value)
      .join("")
  );
}
