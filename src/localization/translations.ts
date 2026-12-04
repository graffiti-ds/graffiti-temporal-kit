/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Provides built-in translations and locale resolution for library-specific date and time
 * expressions.
 *
 * Native ECMAScript Intl APIs remain responsible for formatting dates, times, numbers, durations
 * and relative-time expressions.
 *
 * This module complements native internationalization with a small collection of translated labels
 * and separators, such as Today, Yesterday, Just now, calendar week and quarter.
 *
 * Applications can override individual translations or supply translations for additional languages
 * without modifying the library.
 */

import type {
  DateTimeTranslations,
  FormatOptions,
  TranslationCatalog,
} from "../types.js";
import { dateTimeFormatter, relativeFormatter } from "../internal/intl.js";
import ar from "./locales/ar.js";
import cs from "./locales/cs.js";
import da from "./locales/da.js";
import de from "./locales/de.js";
import en from "./locales/en.js";
import es from "./locales/es.js";
import fi from "./locales/fi.js";
import fr from "./locales/fr.js";
import hi from "./locales/hi.js";
import it from "./locales/it.js";
import ja from "./locales/ja.js";
import nb from "./locales/nb.js";
import nl from "./locales/nl.js";
import pl from "./locales/pl.js";
import ptPT from "./locales/pt-PT.js";
import ru from "./locales/ru.js";
import sv from "./locales/sv.js";
import tr from "./locales/tr.js";
import uk from "./locales/uk.js";
import zhHans from "./locales/zh-Hans.js";
import zhHant from "./locales/zh-Hant.js";

/*
 * Built-in translation catalogs
 *
 * Each catalog contains the complete set of library-specific translations for a particular
 * language, region or writing system.
 *
 * Most catalogs are identified by their base language. Portuguese explicitly targets Portugal,
 * while Chinese distinguishes between Simplified and Traditional writing systems.
 */

const catalogs = {
  ar,
  cs,
  da,
  de,
  en,
  es,
  fi,
  fr,
  hi,
  it,
  ja,
  nb,
  nl,
  pl,
  "pt-PT": ptPT,
  ru,
  sv,
  tr,
  uk,
  "zh-Hans": zhHans,
  "zh-Hant": zhHant,
} satisfies Record<string, DateTimeTranslations>;
const catalogLookup: Readonly<Partial<Record<string, DateTimeTranslations>>> =
  catalogs;

/**
 * Locale identifiers for which the library provides built-in translations.
 *
 * This list describes the availability of explicit translation catalogs, not the complete set of
 * locales supported by the library.
 *
 * Additional locales can be formatted through native Intl APIs and supplemented with
 * application-provided translations.
 *
 * The array is frozen to prevent accidental modification at runtime.
 */
export const supportedTranslationLocales = Object.freeze(
  Object.keys(catalogs) as (keyof typeof catalogs)[],
);

// Only library-owned, immutable catalogs are memoized; mutable caller objects
// must be canonicalized again so subsequent edits remain observable.
const canonicalCatalogs = new WeakSet<TranslationCatalog>();
export function canonicalTranslations(
  source?: TranslationCatalog,
): TranslationCatalog {
  if (!source) return {};
  if (canonicalCatalogs.has(source)) return source;
  const result: Record<string, Partial<DateTimeTranslations>> = Object.create(
    null,
  );
  for (const [key, labels] of Object.entries(source)) {
    const tag = Intl.getCanonicalLocales(key)[0]!;
    result[tag] = { ...result[tag], ...labels };
  }
  for (const labels of Object.values(result)) Object.freeze(labels);
  Object.freeze(result);
  canonicalCatalogs.add(result);
  return result;
}

/**
 * Determines the effective locale selected by native Intl.
 *
 * The requested locale may be a single identifier or an ordered list of preferred locales. The
 * runtime selects an available locale according to its locale negotiation rules.
 *
 * Using the locale resolved by the relative-time formatter keeps library-specific translations
 * consistent with native relative-time expressions, including locale fallback behavior.
 *
 * @param options - Formatting options containing the preferred locale
 * or locale fallback list.
 *
 * @returns The locale identifier resolved by native Intl.
 */
export function localeTag(options: FormatOptions): string {
  return relativeFormatter(options).resolvedOptions().locale;
}

/**
 * Resolves the applicable built-in and application-provided translations.
 *
 * Translation selection is based on the effective locale resolved by native Intl rather than the
 * originally requested locale.
 *
 * Built-in catalogs are selected using the most appropriate language, region or writing system.
 *
 * Application-provided translations are then applied in the following order, from lowest to highest
 * priority:
 *
 * 1. Base language, such as "de".
 * 2. Chinese writing system, such as "zh-Hant", where applicable.
 * 3. Locale base name, such as "de-DE".
 * 4. Full locale identifier, including any Unicode extensions.
 *
 * More specific translations override less specific translations. Applications only need to provide
 * the individual labels they want to customize.
 *
 * @param options - Formatting options containing locale preferences and optional custom translation
 * catalogs.
 *
 * @returns The available built-in translations combined with application-provided overrides.
 * Missing translations are not filled with English defaults by this function.
 */
export function translationOverrides(
  options: FormatOptions,
): Partial<DateTimeTranslations> {
  /*
   * Effective locale
   *
   * Parse the resolved locale into its language, region, writing system and optional Unicode
   * extensions.
   */

  const tag = new Intl.Locale(localeTag(options));
  const language = tag.language;

  /*
   * Chinese writing system
   *
   * Chinese translations are selected according to the writing system rather than the language
   * identifier alone.
   *
   * Intl.Locale.maximize() supplies the likely writing system when it is not explicitly included in
   * the locale identifier.
   *
   * Examples:
   *
   * - zh-CN resolves to zh-Hans (Simplified Chinese).
   * - zh-SG resolves to zh-Hans (Simplified Chinese).
   * - zh-TW resolves to zh-Hant (Traditional Chinese).
   * - zh-HK resolves to zh-Hant (Traditional Chinese).
   *
   * An explicitly specified writing system takes precedence over the writing system normally
   * associated with a region.
   */

  const scriptTag =
    language === "zh" ? `zh-${tag.maximize().script}` : undefined;

  /*
   * Built-in translation selection
   *
   * Search for the most appropriate translation catalog in the following order:
   *
   * - Exact locale base name, such as "pt-PT".
   * - Chinese writing system, where applicable.
   * - Base language, such as "de" or "fr".
   * - Norwegian Bokmål for the generic Norwegian language code.
   * - Portuguese from Portugal for Portuguese without a region.
   *
   * Brazilian Portuguese does not explicitly fall back to the Portuguese (Portugal) catalog.
   *
   * If no matching catalog exists, native Intl formatting remains available and custom translations
   * may still be applied.
   */

  const builtIn =
    catalogLookup[tag.baseName] ??
    (scriptTag ? catalogLookup[scriptTag] : undefined) ??
    catalogLookup[language] ??
    (language === "no" ? nb : undefined) ??
    (language === "pt" && !tag.region ? ptPT : undefined);

  /*
   * Custom translation normalization
   *
   * Convert application-provided locale identifiers to their canonical ECMAScript representations
   * before matching them.
   *
   * This ensures that differences in capitalization and recognized locale aliases do not prevent
   * translations from being found.
   *
   * Invalid locale identifiers are rejected by Intl.getCanonicalLocales().
   */

  const custom = canonicalTranslations(options.translations);

  /*
   * Translation merging
   *
   * Start with the selected built-in catalog and apply custom translations from the least specific
   * to the most specific locale.
   *
   * Object spread preserves existing labels unless a subsequent translation record explicitly
   * overrides them.
   */

  return {
    ...builtIn,
    ...custom[language],
    ...(scriptTag ? custom[scriptTag] : undefined),
    ...custom[tag.baseName],
    ...custom[tag.toString()],
  };
}

/**
 * Returns a complete set of library-specific translations.
 *
 * Starts with the English translation catalog and applies the resolved built-in and
 * application-provided translations.
 *
 * English acts as the final fallback for labels that are not available in the selected translation
 * catalog.
 *
 * Unlike translationOverrides(), this function always returns a complete DateTimeTranslations
 * record, allowing callers to access every required label and separator directly.
 *
 * @param options - Formatting options containing locale preferences and optional custom
 * translations.
 *
 * @returns A complete translation record containing all required library-specific labels and
 * separators.
 */
export function phrases(options: FormatOptions): DateTimeTranslations {
  return {
    ...en,
    ...translationOverrides(options),
  };
}

/** Substitutes named fields without interpreting replacement strings as patterns. */
export function applyPattern(
  pattern: string,
  fields: Record<string, string>,
): string {
  return pattern.replace(/\{([a-zA-Z]+)\}/g, (token, key: string) =>
    Object.hasOwn(fields, key) ? fields[key]! : token,
  );
}

/** Combines separately formatted date and time strings using a localized pattern. */
export function composeDateTime(
  date: string,
  time: string,
  options: FormatOptions,
): string {
  const terms = translationOverrides(options);
  if (terms.dateTimePattern !== undefined)
    return applyPattern(terms.dateTimePattern, { date, time });
  if (terms.dateTimeSeparator !== undefined)
    return `${date}${terms.dateTimeSeparator}${time}`;
  // Use native date/time ordering and the connecting literals for locales without a catalog.
  const probe = new Date(0);
  const parts = dateTimeFormatter(options, {
    dateStyle: "medium",
    timeStyle: "short",
  }).formatToParts(probe);
  const timeFields = new Set([
    "hour",
    "minute",
    "second",
    "fractionalSecond",
    "dayPeriod",
    "timeZoneName",
  ]);
  const dateFields = new Set([
    "weekday",
    "era",
    "year",
    "relatedYear",
    "yearName",
    "month",
    "day",
  ]);
  const firstDate = parts.findIndex((p) => dateFields.has(p.type));
  const firstTime = parts.findIndex((p) => timeFields.has(p.type));
  if (firstDate < 0 || firstTime < 0)
    return `${date}${en.dateTimeSeparator}${time}`;
  const dateFirst = firstDate < firstTime;
  const firstFields = dateFirst ? dateFields : timeFields;
  const secondIndex = dateFirst ? firstTime : firstDate;
  let lastFirst = secondIndex - 1;
  while (lastFirst >= 0 && !firstFields.has(parts[lastFirst]!.type))
    lastFirst--;
  let separator = parts
    .slice(lastFirst + 1, secondIndex)
    .map((p) => p.value)
    .join("");
  // Date-only and time-only patterns may have their own leading or trailing
  // literals (e.g. the final dot in Korean dates). Those already belong to
  // the independently formatted values, so do not duplicate them.
  const dateParts = dateTimeFormatter(options, {
    dateStyle: "medium",
  }).formatToParts(probe);
  const timeParts = dateTimeFormatter(options, {
    timeStyle: "short",
  }).formatToParts(probe);
  const firstParts = dateFirst ? dateParts : timeParts;
  const secondParts = dateFirst ? timeParts : dateParts;
  const tail = firstParts.at(-1);
  const head = secondParts[0];
  if (tail?.type === "literal" && separator.startsWith(tail.value))
    separator = separator.slice(tail.value.length);
  if (head?.type === "literal" && separator.endsWith(head.value))
    separator = separator.slice(0, -head.value.length);
  return dateFirst
    ? `${date}${separator}${time}`
    : `${time}${separator}${date}`;
}
