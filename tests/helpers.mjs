/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Temporarily replaces an own property for a synchronous test. Restores the original descriptor
 * even if the callback throws.
 * @param {object} target - Object containing the property.
 * @param {string | symbol} key - Property to replace.
 * @param {unknown} value - Temporary value.
 * @param {() => void} run - Synchronous test callback.
 */
export function withTemporaryProperty(target, key, value, run) {
  const original = Object.getOwnPropertyDescriptor(target, key);
  try {
    Object.defineProperty(target, key, { value, configurable: true });
    run();
  } finally {
    if (original) Object.defineProperty(target, key, original);
    else delete target[key];
  }
}
