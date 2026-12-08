/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Checks public npm release eligibility and confirms archive integrity after publication.
 * Only stable versions are accepted; existing versions are immutable and latest must not regress.
 */

import { setTimeout as sleep } from "node:timers/promises";
import { retryRead, pollRegistry } from "./registry.mjs";
import { stableParts, compareStableVersions } from "./versions.mjs";

export const registry = "https://registry.npmjs.org/";

/**
 * Reads exact-version or latest metadata with a 15-second timeout and bounded retries.
 * Only HTTP 404 represents a missing package; malformed or permanent failures are rejected.
 *
 * @param {string} name - Full npm package name, including its scope if applicable.
 * @param {string} version - Exact package version or the "latest" distribution tag.
 * @param {object} [options] - Optional dependencies for registry communication.
 * @param {typeof fetch} [options.request=fetch] - Function used to perform HTTP requests.
 * @param {typeof sleep} [options.wait=sleep] - Function used to delay retry attempts.
 * @returns {Promise<object | null>} Registry metadata, or null if unavailable.
 * @throws {Error} If the request fails permanently or returns unexpected metadata.
 */
export async function readVersion(name, version, { request = fetch, wait = sleep } = {}) {
  const url = `${registry}${encodeURIComponent(name)}/${encodeURIComponent(version)}`;

  const response = await retryRead(
    async () => {
      let result;
      try {
        result = await request(url, {
          headers: { accept: "application/json", "cache-control": "no-cache" },
          signal: AbortSignal.timeout(15_000)
        });
      } catch (error) {
        throw Object.assign(new Error("npm registry request failed", { cause: error }), { transient: true });
      }
      if (result.status !== 404 && !result.ok) {
        throw Object.assign(new Error(`npm registry lookup failed: HTTP ${result.status}`), {
          transient: result.status === 408 || result.status === 429 || result.status >= 500
        });
      }
      return result;
    },
    { wait, retryable: (error) => error.transient === true }
  );

  if (response.status === 404) return null;

  // Invalid metadata is a permanent failure, not a missing version or a retryable error.
  const metadata = await response.json();
  if (
    metadata?.name !== name ||
    typeof metadata.version !== "string" ||
    (version !== "latest" && metadata.version !== version)
  ) {
    throw new Error("Unexpected npm registry response");
  }
  return metadata;
}

/**
 * Checks immutable exact versions first, then rejects candidates not newer than latest.
 *
 * @param {{ name: string, version: string }} pkg - Candidate package identity.
 * @param {object} [options] - Optional registry request and retry dependencies.
 * @returns {Promise<
 *   { status: "existing" | "older", metadata: object } |
 *   { status: "publish" }
 * >} Release eligibility result and relevant registry metadata, if applicable.
 * @throws {Error} If version validation or a registry lookup fails.
 */
export async function releaseEligibility(pkg, options) {
  stableParts(pkg.version);

  const existing = await readVersion(pkg.name, pkg.version, options);
  if (existing) return { status: "existing", metadata: existing };

  // Prevent an older release candidate from moving the latest tag backwards.
  const latest = await readVersion(pkg.name, "latest", options);
  if (latest && compareStableVersions(pkg.version, latest.version) <= 0) {
    return { status: "older", metadata: latest };
  }

  return { status: "publish" };
}

/**
 * Confirms exact and latest SHA-512 integrity with bounded propagation polling.
 * Rejects conflicting bytes or a newer latest tag without modifying registry state.
 *
 * @param {{ name: string, version: string, integrity: string }} pkg - Published package
 *   identity and expected archive integrity in SRI format.
 * @param {object} [options] - Optional registry request and retry dependencies.
 * @returns {Promise<void>} Resolves when publication has been confirmed.
 * @throws {Error} If integrity verification fails, latest advances concurrently,
 *   or publication cannot be confirmed within the retry limit.
 */
export async function verifyPublished(pkg, { wait = sleep, ...options } = {}) {
  const confirmed = await pollRegistry(
    async () => {
      const exact = await readVersion(pkg.name, pkg.version, { ...options, wait });
      if (!exact) return;
      if (exact.dist?.integrity !== pkg.integrity) throw new Error("Published npm archive integrity mismatch");

      const latest = await readVersion(pkg.name, "latest", { ...options, wait });
      if (latest?.version === pkg.version) {
        if (latest.dist?.integrity !== pkg.integrity) throw new Error("Published latest archive integrity mismatch");
        return true;
      }
      if (latest && compareStableVersions(latest.version, pkg.version) > 0) {
        throw new Error("npm latest advanced concurrently; refusing to change it");
      }
    },
    { wait, delay: 2000 }
  );
  if (!confirmed) throw new Error("Published package or latest tag was not confirmed by the registry");
}
