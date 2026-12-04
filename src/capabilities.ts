/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Provides diagnostic utilities for checking internationalization capabilities in the current
 * JavaScript runtime.
 *
 * These utilities help applications determine which native Intl APIs are available, which locales
 * are supported and whether optional features such as duration formatting and Temporal are present.
 *
 * Runtime capabilities depend on the browser, Node.js version and installed internationalization
 * data.
 *
 * The diagnostic functions do not install polyfills, modify global objects or change the host
 * environment. Applications remain responsible for providing additional runtime capabilities if
 * needed.
 */

import type { LocaleInput } from "./types.js";
import { supportedTranslationLocales } from "./localization/translations.js";

/*
 * Supported Intl APIs
 *
 * Names of the Intl constructors inspected by the diagnostic functions.
 *
 * Some APIs are widely available, while newer APIs such as DurationFormat may not yet be supported
 * by all browsers and Node.js versions.
 */

const names = [
  "DateTimeFormat",
  "RelativeTimeFormat",
  "NumberFormat",
  "ListFormat",
  "Locale",
  "DurationFormat",
] as const;

/**
 * Provides access to the global Intl namespace for runtime inspection.
 *
 * Uses a generic property record so that optional APIs can be inspected without requiring their
 * declarations in the configured TypeScript standard library.
 *
 * @returns The global Intl namespace, or undefined if unavailable.
 */
const intl = () =>
  globalThis.Intl as unknown as Record<string, unknown> | undefined;

/**
 * Reports the internationalization APIs available in the current JavaScript runtime.
 *
 * Each property indicates whether a particular native or globally installed API is available.
 *
 * Range formatting is checked separately because the presence of Intl.DateTimeFormat does not
 * necessarily imply support for its formatRange method.
 *
 * These capabilities describe the host environment rather than the functionality provided by the
 * library itself. For example, duration formatting remains available through the library's fallback
 * even when native Intl.DurationFormat is missing.
 *
 * @returns An object containing runtime capability flags.
 *
 * @example
 * ```typescript
 * const capabilities = getRuntimeCapabilities();
 *
 * if (!capabilities.durationFormat) {
 *   console.log("Native duration formatting is unavailable.");
 * }
 * ```
 */
export function getRuntimeCapabilities(): RuntimeCapabilities {
  const api = intl();

  /*
   * Check whether the requested Intl constructor exists and is callable. Checking the property type
   * also avoids treating arbitrary global values as available APIs.
   */

  const has = (name: (typeof names)[number]) =>
    typeof api?.[name] === "function";

  return {
    /** Support for localized date and time formatting. */
    dateTimeFormat: has("DateTimeFormat"),

    /** Support for localized relative-time expressions. */
    relativeTimeFormat: has("RelativeTimeFormat"),

    /** Support for localized numbers, digits and unit names. */
    numberFormat: has("NumberFormat"),

    /** Support for combining values using localized list patterns. */
    listFormat: has("ListFormat"),

    /** Support for inspecting and resolving locale identifiers. */
    locale: has("Locale"),

    /**
     * Support for native date and time range formatting.
     *
     * Requires both Intl.DateTimeFormat and its formatRange method.
     */
    dateTimeRangeFormat:
      has("DateTimeFormat") &&
      typeof Intl.DateTimeFormat.prototype.formatRange === "function",

    /**
     * Support for native localized duration formatting.
     *
     * If unavailable, the library uses its localized fallback.
     */
    durationFormat: has("DurationFormat"),

    /**
     * Availability of a globally accessible Temporal.Instant constructor.
     *
     * This may indicate either native Temporal support or a polyfill installed on the global
     * object.
     *
     * A false value does not prevent the library from accepting Temporal objects created by an
     * independently imported polyfill.
     */
    temporal:
      typeof (globalThis as { Temporal?: { Instant?: unknown } }).Temporal
        ?.Instant === "function",
  };
}

/**
 * Reports native internationalization support for one or more locales.
 *
 * Locale support may vary between Intl APIs because the availability of localization data depends
 * on the runtime implementation.
 *
 * Each requested locale is canonicalized and checked independently against the available native
 * formatters.
 *
 * Built-in translation catalogs are reported separately because the presence of a library-specific
 * translation does not guarantee that the runtime provides complete internationalization data for
 * that locale.
 *
 * @param locale - A BCP 47 locale identifier or an ordered list of
 * preferred locale identifiers.
 *
 * @returns Canonicalized locale identifiers, formatter-specific support,
 * the effective relative-time locale and available translation catalogs.
 *
 * @throws {TypeError} If Intl.getCanonicalLocales is unavailable.
 * @throws {RangeError} If a supplied locale identifier is invalid.
 *
 * @example
 * ```typescript
 * const capabilities = getLocaleCapabilities("de-DE");
 *
 * console.log(capabilities.baselineSupported);
 * console.log(capabilities.resolvedLocale);
 * ```
 *
 * @example
 * ```typescript
 * const capabilities = getLocaleCapabilities([
 *   "pt-PT",
 *   "en-GB"
 * ]);
 *
 * console.log(capabilities.requested);
 * console.log(capabilities.dateTimeFormat);
 * ```
 */
export function getLocaleCapabilities(locale: LocaleInput): LocaleCapabilities {
  if (typeof globalThis.Intl?.getCanonicalLocales !== "function")
    throw new TypeError(
      "Intl.getCanonicalLocales is required for locale diagnostics",
    );
  /*
   * Locale canonicalization
   *
   * Normalize the supplied locale identifiers using native Intl.
   *
   * Canonicalization standardizes locale identifier capitalization, resolves recognized aliases and
   * removes duplicate entries.
   *
   * The original preference order is preserved.
   */

  const requested = Intl.getCanonicalLocales(locale as string | string[]);

  /*
   * Formatter-specific locale support
   *
   * Use the native supportedLocalesOf method to determine which requested locales each formatter
   * can support without falling back to the runtime's default locale.
   *
   * Return an empty array when the formatter or its locale support inspection method is
   * unavailable.
   */

  const check = (name: (typeof names)[number]): string[] => {
    const constructor = intl()?.[name] as
      | {
          supportedLocalesOf?: (locales: string[]) => string[];
        }
      | undefined;

    return typeof constructor?.supportedLocalesOf === "function"
      ? constructor.supportedLocalesOf(requested)
      : [];
  };

  /*
   * Inspect each formatting API independently.
   *
   * DurationFormat is optional and is therefore reported separately from the four core formatting
   * APIs.
   */

  const dateTimeFormat = check("DateTimeFormat");
  const relativeTimeFormat = check("RelativeTimeFormat");
  const numberFormat = check("NumberFormat");
  const listFormat = check("ListFormat");
  const durationFormat = check("DurationFormat");

  /*
   * Build the locale capability report.
   *
   * Include the canonicalized request, native locale support, baseline compatibility, effective
   * locale and built-in translations.
   */

  return {
    /**
     * Canonicalized locale identifiers in their original preference order.
     */
    requested,

    /** Requested locales supported by native date and time formatting. */
    dateTimeFormat,

    /** Requested locales supported by native relative-time formatting. */
    relativeTimeFormat,

    /** Requested locales supported by native number formatting. */
    numberFormat,

    /** Requested locales supported by native list formatting. */
    listFormat,

    /** Requested locales supported by native duration formatting. */
    durationFormat,

    /**
     * Indicates whether every requested locale is supported by all four core formatting APIs:
     *
     * - Intl.DateTimeFormat
     * - Intl.RelativeTimeFormat
     * - Intl.NumberFormat
     * - Intl.ListFormat
     *
     * Native DurationFormat support is not required because the library provides a localized
     * fallback.
     *
     * An empty request returns false. This flag checks all requested locales, not just the first
     * supported locale in a fallback list.
     */
    baselineSupported:
      requested.length > 0 &&
      [dateTimeFormat, relativeTimeFormat, numberFormat, listFormat].every(
        (values) => requested.every((tag) => values.includes(tag)),
      ),

    /**
     * Effective locale selected by native relative-time formatting.
     *
     * Uses the same locale negotiation mechanism as the library's translation resolution. This
     * ensures that diagnostic information reflects the locale used for library-specific phrases.
     *
     * Returns null if Intl.RelativeTimeFormat is unavailable.
     */
    resolvedLocale:
      typeof Intl.RelativeTimeFormat === "function"
        ? new Intl.RelativeTimeFormat(requested).resolvedOptions().locale
        : null,

    /**
     * Locale identifiers for which the library provides explicit translation catalogs.
     *
     * This list is independent of native Intl locale support. Additional locales may be supported
     * through native Intl or application-provided translations.
     *
     * The array is frozen to prevent accidental modification.
     */
    builtInTranslationLocales: supportedTranslationLocales,
  };
}

/** Presence of global internationalization APIs; not a full conformance test. */
export interface RuntimeCapabilities {
  dateTimeFormat: boolean;
  relativeTimeFormat: boolean;
  numberFormat: boolean;
  listFormat: boolean;
  locale: boolean;
  dateTimeRangeFormat: boolean;
  durationFormat: boolean;
  temporal: boolean;
}

/** Locale coverage of native formatters and available built-in translations. */
export interface LocaleCapabilities {
  requested: string[];
  dateTimeFormat: string[];
  relativeTimeFormat: string[];
  numberFormat: string[];
  listFormat: string[];
  durationFormat: string[];
  /** True when a nonempty request is supported by all four core formatters. */
  baselineSupported: boolean;
  resolvedLocale: string | null;
  builtInTranslationLocales: typeof supportedTranslationLocales;
}
