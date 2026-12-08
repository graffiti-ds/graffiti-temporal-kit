/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

import { setTimeout as sleep } from "node:timers/promises";

/**
 * Retries a read operation at most three times after its first attempt. The caller
 * classifies transport-specific errors; writes must never use this helper.
 */
export async function retryRead(read, { retryable, wait = sleep }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt === 3 || !retryable(error)) throw error;
      await wait(1000 * 2 ** attempt);
    }
  }
}

/**
 * Polls registry state up to six times after a write. Undefined means propagation
 * is pending; any other result confirms a terminal outcome. Errors fail immediately.
 */
export async function pollRegistry(read, { wait = sleep, delay = 1000 } = {}) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const result = await read();
    if (result !== undefined) return result;
    if (attempt < 5) await wait(delay * 2 ** attempt);
  }
}
