/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests the bounded formatter caches and stable cache-key generation.
 *
 * The library uses least recently used (LRU) caches to reuse native Intl formatter instances
 * without allowing memory usage to grow indefinitely.
 *
 * Coverage includes:
 *
 * - Cache capacity limits and eviction behavior.
 * - Access-order updates when retrieving existing entries.
 * - Avoidance of repeated formatter construction.
 * - Stable keys for equivalent formatting configurations.
 * - Independent capacity limits for each native formatter type.
 * - Numbering-system precedence when constructing number formatters.
 *
 * Both the internal cache implementation and its integration with the public formatting functions
 * are tested.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDate } from "../dist/index.js";
import { BoundedCache, stableKey } from "../dist/internal/cache.js";
import {
  cacheStats,
  dateTimeFormatter,
  relativeFormatter,
  numberFormatter,
  listFormatter,
  durationFormatter,
} from "../dist/internal/intl.js";

const EXPECTED_CACHE_CAPACITIES = {
  dateTimes: 64,
  relatives: 32,
  numbers: 64,
  lists: 32,
  durations: 16,
};

test("Public date formatting reuses equivalent formatter configurations", () => {
  const options = { locale: "en-GB", timeZone: "UTC" };
  const before = dateTimeFormatter(options, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const dateOptions = { year: "numeric", month: "long", day: "numeric" };
  const sizeBefore = cacheStats().dateTimes;
  assert.equal(
    formatDate("2026-12-03", { ...options, intl: dateOptions }),
    "3 December 2026",
  );
  assert.equal(cacheStats().dateTimes, sizeBefore);
  assert.strictEqual(
    dateTimeFormatter(options, {
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
    before,
  );
  assert.notStrictEqual(
    dateTimeFormatter(options, { year: "2-digit" }),
    before,
  );
});

test("Cache hits update access order and do not execute the factory", () => {
  const cache = new BoundedCache(2);
  const originalValue = {};

  cache.get("a", () => originalValue);
  cache.get("b", () => 2);

  assert.equal(
    cache.get("a", () => assert.fail("unexpected cache miss")),
    originalValue,
  );

  cache.get("c", () => 3);

  assert.equal(
    cache.get("a", () => assert.fail("recent entry evicted")),
    originalValue,
  );

  assert.equal(
    cache.get("b", () => 4),
    4,
  );

  assert.equal(cache.size, 2);
});

test("Stable keys ignore option order and undefined values but retain locale preference", () => {
  assert.equal(
    stableKey("en", { b: 2, a: 1 }),
    stableKey("en", { a: 1, b: 2, c: undefined }),
  );

  assert.notEqual(stableKey(["en", "de"], {}), stableKey(["de", "en"], {}));
});

test("Distinct formatter keys exercise each cache capacity", () => {
  for (let i = 0; i < 80; i++) {
    const options = {
      locale: `en-GB-x-test${i}`,
    };

    dateTimeFormatter(options, { year: "numeric" });
    relativeFormatter(options);
    numberFormatter(options, {});
    listFormatter(options, "long");
    durationFormatter(options, "long");
  }

  assert.deepEqual(cacheStats(), {
    ...EXPECTED_CACHE_CAPACITIES,
    durations:
      typeof Intl.DurationFormat === "function"
        ? EXPECTED_CACHE_CAPACITIES.durations
        : 0,
  });
});

test("Number formatter preserves native numbering options unless shared options override them", () => {
  assert.equal(
    numberFormatter(
      { locale: "en-GB" },
      { numberingSystem: "arab" },
    ).resolvedOptions().numberingSystem,
    "arab",
  );

  assert.equal(
    numberFormatter(
      {
        locale: "en-GB",
        numberingSystem: "latn",
      },
      {
        numberingSystem: "arab",
      },
    ).resolvedOptions().numberingSystem,
    "latn",
  );
});

for (const limit of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
  test(`Rejects invalid cache capacity ${limit}`, () =>
    assert.throws(() => new BoundedCache(limit), RangeError));
}

for (const value of [0, false, "", null, undefined]) {
  test(`Caches falsy value ${String(value)}`, () => {
    const cache = new BoundedCache(1);
    cache.get("key", () => value);
    assert.strictEqual(
      cache.get("key", () => assert.fail("unexpected cache miss")),
      value,
    );
  });
}

test("A failed factory does not insert an entry or disturb eviction order", () => {
  const cache = new BoundedCache(2);
  cache.get("a", () => 1);
  cache.get("b", () => 2);
  assert.throws(
    () =>
      cache.get("failed", () => {
        throw new Error("factory failure");
      }),
    /factory failure/,
  );
  assert.equal(cache.size, 2);
  cache.get("c", () => 3);
  assert.equal(
    cache.get("b", () => assert.fail("unexpected eviction")),
    2,
  );
  assert.equal(
    cache.get("a", () => 4),
    4,
  );
});

test("Stable keys distinguish meaningful values and escaped delimiters", () => {
  const keys = [
    stableKey([], {}),
    stableKey("en", {}),
    stableKey("de", {}),
    stableKey("en", { a: 1 }),
    stableKey("en", { a: 2 }),
    stableKey("en", { a: 'x",y' }),
    stableKey("en", { "a:x": "y" }),
  ];
  assert.equal(new Set(keys).size, keys.length);
});
