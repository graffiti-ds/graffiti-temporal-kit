/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Defines shared constants for date and time calculations and default formatting configuration.
 *
 * Centralizing these values ensures consistent behavior throughout the library and avoids
 * duplicated numeric values and settings.
 */

/*
 * Time units
 *
 * Fixed conversion factors between milliseconds and larger time units.
 *
 * These constants represent elapsed time rather than local calendar periods. A local calendar day
 * may be shorter or longer than 24 hours due to daylight saving time or other time-zone offset
 * changes.
 */

/** Number of milliseconds in one second. */
export const MILLISECONDS_PER_SECOND = 1_000;

/** Number of milliseconds in one minute. */
export const MILLISECONDS_PER_MINUTE = 60 * MILLISECONDS_PER_SECOND;

/** Number of milliseconds in one hour. */
export const MILLISECONDS_PER_HOUR = 60 * MILLISECONDS_PER_MINUTE;

/** Number of milliseconds in a fixed 24-hour day. */
export const MILLISECONDS_PER_DAY = 24 * MILLISECONDS_PER_HOUR;

/*
 * Timestamp limits
 *
 * JavaScript Date supports timestamps within a finite range around the Unix epoch. Values outside
 * this range produce invalid dates.
 */

/** Maximum Unix timestamp in milliseconds supported by JavaScript Date. */
export const MAX_DATE_TIMESTAMP = 8_640_000_000_000_000;

/*
 * Default formatting configuration
 *
 * Explicit defaults ensure that formatting behavior does not depend on the host system's language,
 * time zone or clock preferences.
 *
 * Applications can override these defaults through formatting options or a configured formatter
 * instance.
 */

/** Default locale: British English. */
export const DEFAULT_LOCALE = "en-GB";

/** Default time zone: Coordinated Universal Time (UTC). */
export const DEFAULT_TIME_ZONE = "UTC";

/** Default clock convention: 24-hour clock with hours from 00 to 23. */
export const DEFAULT_HOUR_CYCLE = "h23";

/** Exact conversion factors for fixed-width BigInt duration arithmetic. */
export const NANOSECONDS_PER_MICROSECOND = 1_000n;
export const NANOSECONDS_PER_MILLISECOND = 1_000n * NANOSECONDS_PER_MICROSECOND;
export const NANOSECONDS_PER_SECOND = BigInt(MILLISECONDS_PER_SECOND) * NANOSECONDS_PER_MILLISECOND;
export const NANOSECONDS_PER_MINUTE = BigInt(MILLISECONDS_PER_MINUTE) * NANOSECONDS_PER_MILLISECOND;
export const NANOSECONDS_PER_HOUR = BigInt(MILLISECONDS_PER_HOUR) * NANOSECONDS_PER_MILLISECOND;
export const NANOSECONDS_PER_DAY = BigInt(MILLISECONDS_PER_DAY) * NANOSECONDS_PER_MILLISECOND;
export const NANOSECONDS_PER_WEEK = 7n * NANOSECONDS_PER_DAY;
export const MAX_DURATION_NANOSECONDS = BigInt(Number.MAX_SAFE_INTEGER) * NANOSECONDS_PER_MILLISECOND;

/** Average Gregorian lengths for approximate elapsed relative-time formatting. */
export const AVERAGE_DAYS_PER_GREGORIAN_YEAR = 365.2425;
export const AVERAGE_DAYS_PER_GREGORIAN_MONTH = AVERAGE_DAYS_PER_GREGORIAN_YEAR / 12;
