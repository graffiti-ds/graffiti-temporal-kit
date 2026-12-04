/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests runtime capabilities and locale compatibility diagnostics.
 *
 * Coverage includes:
 *
 * - Availability of native Intl formatting APIs.
 * - Availability of globally accessible Temporal support.
 * - Detection of missing optional and core formatting APIs.
 * - Locale identifier canonicalization and duplicate removal.
 * - Native locale support and fallback behavior.
 * - Availability of built-in translation catalogs.
 *
 * Tests that temporarily modify global APIs restore their original property descriptors to prevent
 * changes from affecting other tests.
 *
 * Native API availability and locale resolution are compared against the runtime's own Intl
 * implementation where appropriate.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getRuntimeCapabilities,
  getLocaleCapabilities,
  supportedTranslationLocales,
} from "../dist/index.js";

import { withTemporaryProperty } from "./helpers.mjs";

const INTL_CAPABILITY_NAMES = [
  ["dateTimeFormat", "DateTimeFormat"],
  ["relativeTimeFormat", "RelativeTimeFormat"],
  ["numberFormat", "NumberFormat"],
  ["listFormat", "ListFormat"],
  ["locale", "Locale"],
  ["durationFormat", "DurationFormat"],
];
const EXPECTED_SUPPORTED_LOCALES = [
  "en-GB",
  "de-DE",
  "fr-FR",
  "it-IT",
  "tr-TR",
  "es-ES",
  "pt-PT",
  "nl-NL",
  "sv-SE",
  "fi-FI",
  "da-DK",
  "nb-NO",
  "pl-PL",
  "cs-CZ",
  "ar-EG",
  "zh-CN",
  "zh-TW",
  "ja-JP",
  "hi-IN",
  "ru-RU",
  "uk-UA",
];

test("Runtime capabilities reflect native API availability", () => {
  const capabilities = getRuntimeCapabilities();
  for (const [key, name] of INTL_CAPABILITY_NAMES)
    assert.equal(capabilities[key], typeof Intl[name] === "function", name);
  assert.equal(
    capabilities.dateTimeRangeFormat,
    typeof Intl.DateTimeFormat.prototype.formatRange === "function",
  );
  assert.equal(
    capabilities.temporal,
    typeof globalThis.Temporal?.Instant === "function",
  );
});

for (const value of [undefined, {}]) {
  test(`Unavailable duration formatter (${String(value)})`, () => {
    const original = Object.getOwnPropertyDescriptor(Intl, "DurationFormat");
    withTemporaryProperty(Intl, "DurationFormat", value, () => {
      assert.equal(getRuntimeCapabilities().durationFormat, false);
      assert.deepEqual(getLocaleCapabilities("en-GB").durationFormat, []);
    });
    assert.deepEqual(
      Object.getOwnPropertyDescriptor(Intl, "DurationFormat"),
      original,
    );
  });
}
test("Missing range formatter is reported", () => {
  withTemporaryProperty(
    Intl.DateTimeFormat.prototype,
    "formatRange",
    undefined,
    () => assert.equal(getRuntimeCapabilities().dateTimeRangeFormat, false),
  );
});

for (const [key, name] of INTL_CAPABILITY_NAMES.slice(0, 4)) {
  test(`Missing core formatter ${name}`, () => {
    withTemporaryProperty(Intl, name, undefined, () => {
      const result = getLocaleCapabilities("en-GB");
      assert.equal(getRuntimeCapabilities()[key], false);
      assert.equal(result.baselineSupported, false);
      assert.deepEqual(result[key], []);
      if (key === "relativeTimeFormat")
        assert.equal(result.resolvedLocale, null);
    });
  });
}
for (const value of [
  undefined,
  {},
  { Instant: {} },
  { Instant: function Instant() {} },
]) {
  test(`Temporal detection with ${String(value?.Instant)}`, () => {
    withTemporaryProperty(globalThis, "Temporal", value, () =>
      assert.equal(
        getRuntimeCapabilities().temporal,
        typeof value?.Instant === "function",
      ),
    );
  });
}
test("Locale diagnostics canonicalize and preserve preference order", () => {
  const result = getLocaleCapabilities(["zz-ZZ", "de-de", "DE-de"]);
  assert.deepEqual(result.requested, ["zz-ZZ", "de-DE"]);
  assert.equal(result.baselineSupported, false);
  assert.equal(
    result.resolvedLocale,
    new Intl.RelativeTimeFormat(result.requested).resolvedOptions().locale,
  );
  for (const [key, name] of INTL_CAPABILITY_NAMES.filter(
    ([key]) => key !== "locale",
  )) {
    assert.deepEqual(
      result[key],
      Intl[name]?.supportedLocalesOf(result.requested) ?? [],
      name,
    );
  }
});

test("Empty and invalid locale requests are distinguished", () => {
  assert.equal(getLocaleCapabilities([]).baselineSupported, false);
  assert.throws(() => getLocaleCapabilities("not_a_locale"), RangeError);
});

test("Supported locale preferences establish baseline support", () =>
  assert.equal(
    getLocaleCapabilities(["en-GB", "de-DE"]).baselineSupported,
    true,
  ));
test("Diagnostics expose the public translation locale list", () =>
  assert.deepEqual(
    getLocaleCapabilities("en-GB").builtInTranslationLocales,
    supportedTranslationLocales,
  ));
for (const locale of EXPECTED_SUPPORTED_LOCALES) {
  test(`Runtime ICU baseline coverage: ${locale}`, () =>
    assert.ok(getLocaleCapabilities(locale).baselineSupported));
}
test("Temporary property helper restores descriptors after exceptions", () => {
  const target = {};
  Object.defineProperty(target, "existing", { value: 1, configurable: true });
  const original = Object.getOwnPropertyDescriptor(target, "existing");
  assert.throws(
    () =>
      withTemporaryProperty(target, "existing", 2, () => {
        throw new Error("failure");
      }),
    /failure/,
  );
  assert.deepEqual(
    Object.getOwnPropertyDescriptor(target, "existing"),
    original,
  );
  withTemporaryProperty(target, "new", 3, () => assert.equal(target.new, 3));
  assert.equal(Object.hasOwn(target, "new"), false);
});
