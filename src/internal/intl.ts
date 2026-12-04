/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Provides centralized access to native ECMAScript Intl formatters.
 *
 * This module is responsible for:
 *
 * - Applying consistent locale, time-zone and formatting defaults.
 * - Creating and reusing native Intl formatter instances.
 * - Limiting the number of cached formatters to control memory usage.
 * - Detecting optional internationalization APIs at runtime.
 *
 * Centralizing formatter creation avoids duplicated configuration logic and unnecessary
 * initialization of expensive Intl formatter instances.
 *
 * No global objects are modified and no polyfills are installed.
 */

import {
  DEFAULT_LOCALE,
  DEFAULT_TIME_ZONE,
  DEFAULT_HOUR_CYCLE,
} from "./constants.js";
import { BoundedCache, stableKey } from "./cache.js";
import type {
  DisplayStyle,
  FormatOptions,
  LocaleInput,
  RelativeTimeOptions,
} from "../types.js";

/*
 * Formatter caches
 *
 * Each formatter type has its own bounded least recently used (LRU) cache. Formatter instances are
 * reused whenever the same locale and formatting options are requested.
 *
 * Frequently used date-time and number formatters have larger caches. Less frequently used
 * relative-time, list and duration formatters have smaller caches.
 *
 * Independent capacity limits prevent one formatter type from consuming the entire cache capacity.
 */

const dateTimes = new BoundedCache<Intl.DateTimeFormat>(64);
const relatives = new BoundedCache<Intl.RelativeTimeFormat>(32);
const numbers = new BoundedCache<Intl.NumberFormat>(64);
const lists = new BoundedCache<Intl.ListFormat>(32);
const durations = new BoundedCache<DurationFormatter>(16);

/**
 * Returns the current number of cached instances for each formatter type.
 *
 * Intended primarily for automated tests and internal diagnostics. The returned object is a
 * snapshot and does not provide direct access to the underlying caches.
 *
 * @returns Current entry counts for all formatter caches.
 */
export const cacheStats = () => ({
  dateTimes: dateTimes.size,
  relatives: relatives.size,
  numbers: numbers.size,
  lists: lists.size,
  durations: durations.size,
});

/**
 * Determines the locale to use for formatting.
 *
 * The caller may specify either a single locale identifier or an ordered list of preferred locales.
 * Locale fallback lists are passed to Intl, which selects an appropriate supported locale.
 *
 * British English is used when no locale is explicitly configured. This avoids depending on the
 * host system's default language.
 *
 * @param options - Formatting options containing an optional locale.
 * @returns The configured locale or locale list, or "en-GB" by default.
 */
export const getLocale = (options: FormatOptions): LocaleInput =>
  options.locale ?? DEFAULT_LOCALE;

/**
 * Determines the time zone to use for date and time formatting.
 *
 * UTC is used when no time zone is explicitly configured. This ensures that formatting results do
 * not depend on the host system's local time zone.
 *
 * Time-zone identifiers are validated by the native Intl formatter when it is created.
 *
 * @param options - Formatting options containing an optional time zone.
 * @returns The configured time-zone identifier, or "UTC" by default.
 */
export const getTimeZone = (options: FormatOptions): string =>
  options.timeZone ?? DEFAULT_TIME_ZONE;

/**
 * Creates the common Intl options used by date and time formatters.
 *
 * These options control the time zone, clock representation, calendar system and numbering system
 * independently of the specific date or time fields being displayed.
 *
 * The default hour cycle is h23, which represents hours from 00 to 23.
 *
 * Calendar and numbering-system options remain undefined unless explicitly configured, allowing
 * Intl to use locale-specific defaults.
 *
 * @param options - Shared formatting configuration.
 * @returns Common options for Intl.DateTimeFormat.
 */
function baseOptions(options: FormatOptions): Intl.DateTimeFormatOptions {
  return {
    timeZone: getTimeZone(options),
    hourCycle: options.hourCycle ?? DEFAULT_HOUR_CYCLE,
    calendar: options.calendar,
    numberingSystem: options.numberingSystem,
  };
}

/**
 * Retrieves a native date and time formatter.
 *
 * Combines the shared formatting options with additional native Intl options that describe the
 * desired date or time representation.
 *
 * The additional options take precedence over the shared base options. This allows internal callers
 * to select specific formatting behavior, such as rendering floating calendar values in UTC.
 *
 * A stable cache key is generated from the effective locale and options. An existing formatter is
 * reused when the same configuration has already been requested.
 *
 * @param options - Shared locale, time-zone, calendar and numbering configuration.
 * @param overrides - Additional native Intl options that extend or override the shared
 * configuration.
 *
 * @returns A cached or newly created Intl.DateTimeFormat instance.
 */
export function dateTimeFormatter(
  options: FormatOptions,
  overrides: Intl.DateTimeFormatOptions = {},
): Intl.DateTimeFormat {
  const intl = { ...baseOptions(options), ...overrides };
  const locale = getLocale(options);

  return dateTimes.get(
    stableKey(locale, intl),
    () => new Intl.DateTimeFormat(locale, intl),
  );
}

/**
 * Retrieves a native relative-time formatter.
 *
 * Relative-time formatters produce localized expressions such as "5 minutes ago" or "in 3 days".
 *
 * The numeric option determines whether natural-language expressions may be used. For example,
 * numeric: "auto" allows Intl to produce "yesterday" instead of "1 day ago", where supported by the
 * locale.
 *
 * Numeric expressions and the long display style are used by default.
 *
 * @param options - Relative-time formatting configuration, including locale, numbering system,
 * numeric behavior and display style.
 *
 * @returns A cached or newly created Intl.RelativeTimeFormat instance.
 */
export function relativeFormatter(
  options: RelativeTimeOptions,
): Intl.RelativeTimeFormat {
  const locale = getLocale(options);

  const intl: Intl.RelativeTimeFormatOptions & { numberingSystem?: string } = {
    numeric: options.numeric ?? "always",
    style: options.style ?? "long",
    numberingSystem: options.numberingSystem,
  };

  return relatives.get(
    stableKey(locale, intl),
    () => new Intl.RelativeTimeFormat(locale, intl),
  );
}

/**
 * Retrieves a native number formatter.
 *
 * Number formatters provide locale-aware digits, decimal separators, grouping separators and unit
 * representations.
 *
 * They are used when constructing localized values that cannot be produced directly by a dedicated
 * Intl formatter, such as fallback duration formatting and calendar-week labels.
 *
 * An explicitly configured shared numbering system takes precedence over the native number options.
 * Otherwise, preserve the native option.
 *
 * @param options - Shared locale and numbering-system configuration.
 * @param intl - Native Intl.NumberFormat options.
 *
 * @returns A cached or newly created Intl.NumberFormat instance.
 */
export function numberFormatter(
  options: FormatOptions,
  intl: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const locale = getLocale(options);

  const opts = {
    ...intl,
    numberingSystem: options.numberingSystem ?? intl.numberingSystem,
  };

  return numbers.get(
    stableKey(locale, opts),
    () => new Intl.NumberFormat(locale, opts),
  );
}

/**
 * Retrieves a native list formatter for combining localized units.
 *
 * List formatters combine independently formatted values using locale-specific punctuation, spacing
 * and list patterns.
 *
 * The unit list type is particularly useful for combining duration components, such as hours,
 * minutes and seconds.
 *
 * @param options - Shared formatting options used to determine the locale.
 * @param style - Requested long, short or narrow display style.
 *
 * @returns A cached or newly created Intl.ListFormat instance.
 */
export function listFormatter(
  options: FormatOptions,
  style: DisplayStyle,
): Intl.ListFormat {
  const locale = getLocale(options);

  const intl: Intl.ListFormatOptions = {
    style,
    type: "unit",
  };

  return lists.get(
    stableKey(locale, intl),
    () => new Intl.ListFormat(locale, intl),
  );
}

/**
 * Describes the part of the native Intl.DurationFormat API required by this library.
 *
 * Defining a minimal structural interface avoids requiring newer Intl.DurationFormat type
 * declarations in every supported TypeScript environment.
 */
interface DurationFormatter {
  /**
   * Formats duration components as a localized string.
   *
   * @param duration - Numeric duration fields keyed by unit name.
   * @returns The localized duration representation.
   */
  format(duration: Record<string, number>): string;
}

/**
 * Describes the constructor of a compatible duration formatter.
 *
 * This interface allows the native Intl.DurationFormat constructor to be accessed through runtime
 * feature detection, independently of its availability in the configured TypeScript standard
 * library.
 */
interface DurationConstructor {
  new (
    locale: LocaleInput,
    options: {
      style: DisplayStyle;
      numberingSystem?: string;
    },
  ): DurationFormatter;
}

/**
 * Retrieves a native duration formatter if supported by the runtime.
 *
 * Intl.DurationFormat provides localized representations of durations, including language-specific
 * unit names, pluralization and separators.
 *
 * Older browsers and Node.js versions may not provide this API. In that case, this function returns
 * undefined so that the caller can use the library's localized fallback implementation.
 *
 * Feature detection is performed without modifying the global Intl object or installing a polyfill.
 *
 * When available, native duration formatter instances are cached in the same way as other Intl
 * formatters.
 *
 * @param options - Shared locale and numbering-system configuration.
 * @param style - Requested duration display style.
 *
 * @returns A cached or newly created duration formatter, or undefined if Intl.DurationFormat
 * is unavailable.
 */
export function durationFormatter(
  options: FormatOptions,
  style: DisplayStyle,
): DurationFormatter | undefined {
  /*
   * Runtime feature detection
   *
   * Access the optional constructor through a structural type assertion so the code can also
   * compile against TypeScript standard libraries that do not yet declare Intl.DurationFormat.
   */

  const Constructor = (
    Intl as unknown as { DurationFormat?: DurationConstructor }
  ).DurationFormat;

  /*
   * Return undefined when native duration formatting is unavailable. The caller is responsible for
   * selecting the fallback implementation.
   */

  if (typeof Constructor !== "function") {
    return undefined;
  }

  /*
   * Build the effective formatter configuration and reuse an existing instance whenever an
   * equivalent configuration is already cached.
   */

  const locale = getLocale(options);

  const opts = {
    style,
    numberingSystem: options.numberingSystem,
  };

  return durations.get(
    stableKey(locale, opts),
    () => new Constructor(locale, opts),
  );
}
