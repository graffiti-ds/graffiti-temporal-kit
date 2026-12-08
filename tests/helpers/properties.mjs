/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Temporarily replaces an own property for the duration of a synchronous test.
 *
 * The original property descriptor is restored even if the callback throws.
 * If the property did not previously exist as an own property, it is removed
 * after the callback completes.
 *
 * This helper is useful for simulating unavailable browser APIs, modifying global
 * objects or testing fallback behavior without permanently changing the environment.
 *
 * The callback must be synchronous because restoration occurs immediately after
 * the callback returns, without waiting for asynchronous operations.
 *
 * @param {object} target - Object containing or receiving the temporary property.
 * @param {string | symbol} key - Property key to replace.
 * @param {unknown} value - Temporary property value.
 * @param {() => void} run - Synchronous test callback.
 * @throws {Error} If the property cannot be replaced or the callback throws.
 */
export function withTemporaryProperty(target, key, value, run) {
  const original = Object.getOwnPropertyDescriptor(target, key);

  try {
    Object.defineProperty(target, key, { value, configurable: true });
    run();
  } finally {
    // Restore the complete original descriptor, including accessors and property
    // attributes, or remove the temporary property if no own property existed.
    if (original) Object.defineProperty(target, key, original);
    else delete target[key];
  }
}
