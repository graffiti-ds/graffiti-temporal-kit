/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Provides caching utilities for reusable Intl formatter instances.
 *
 * Creating Intl formatters can be relatively expensive. Reusing existing instances avoids
 * unnecessary initialization and improves performance when formatting many values with the same
 * locale and options.
 *
 * Cache sizes are limited to prevent uncontrolled memory growth. Deterministic cache keys ensure
 * that equivalent formatter configurations reuse the same cached instance.
 */

/**
 * A bounded least recently used (LRU) cache.
 *
 * Stores a limited number of values identified by string keys. Whenever the maximum capacity is
 * exceeded, the least recently accessed entry is removed.
 *
 * Each cache operates independently and can be used to store instances of a particular Intl
 * formatter or any other reusable value.
 *
 * @typeParam T - Type of the cached values.
 */
export class BoundedCache<T> {
  /**
   * Stores cached values in insertion order, from least recently used to most recently used.
   *
   * JavaScript Map preserves insertion order, allowing the cache to maintain its access order
   * without an additional data structure.
   */
  readonly #items = new Map<string, T>();

  /**
   * Creates an empty cache with a fixed maximum capacity.
   *
   * @param limit - Maximum number of entries the cache may retain. Must be a positive safe integer.
   *
   * @throws {RangeError} If the specified limit is invalid.
   */
  constructor(readonly limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError("Cache limit must be positive");
    }
  }

  /**
   * Retrieves an existing value or creates a new one if it is not cached.
   *
   * Accessing an existing entry marks it as the most recently used entry. Adding a new entry
   * removes the least recently used entry if the cache exceeds its maximum capacity.
   *
   * @param key - Unique identifier for the cached value.
   * @param create - Factory function that creates the value. Called only if no entry exists for
   * the specified key.
   *
   * @returns The existing or newly created value.
   */
  get(key: string, create: () => T): T {
    /*
     * Cache hit
     *
     * Retrieve the existing value and move its entry to the end of the map, marking it as the most
     * recently used entry.
     */

    if (this.#items.has(key)) {
      const existing = this.#items.get(key)!;

      this.#items.delete(key);
      this.#items.set(key, existing);

      return existing;
    }

    /*
     * Cache miss
     *
     * Create the requested value and add it to the cache as the most recently used entry.
     */

    const value = create();

    this.#items.set(key, value);

    /*
     * Cache eviction
     *
     * If the maximum capacity is exceeded, remove the first entry in the map, which represents the
     * least recently used value.
     */

    if (this.#items.size > this.limit) {
      this.#items.delete(this.#items.keys().next().value!);
    }

    return value;
  }

  /**
   * Returns the current number of cached entries.
   *
   * The returned value never exceeds the configured cache capacity.
   */
  get size(): number {
    return this.#items.size;
  }
}

/**
 * Creates a deterministic cache key from a locale and Intl options.
 *
 * Two option objects containing the same properties and values produce the same cache key,
 * regardless of their property insertion order.
 *
 * Properties with undefined values are omitted because they represent unspecified options.
 *
 * The order of locale fallback lists is preserved because it determines the preferred language when
 * resolving a supported locale.
 *
 * @param locale - A locale identifier or an ordered list of preferred locales.
 * @param options - A plain, non-circular object containing Intl options.
 *
 * @returns A JSON string representing the normalized configuration.
 *
 * @example
 * ```typescript
 * const first = stableKey("de-DE", {
 *   timeZone: "Europe/Berlin",
 *   dateStyle: "long"
 * });
 *
 * const second = stableKey("de-DE", {
 *   dateStyle: "long",
 *   timeZone: "Europe/Berlin"
 * });
 *
 * first === second; // true
 * ```
 */
export function stableKey(locale: string | readonly string[], options: object): string {
  return JSON.stringify([
    locale,
    Object.entries(options)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  ]);
}
