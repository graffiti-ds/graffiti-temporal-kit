/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/** Canonical stable and Azure development version parsing and ordering. */

/** Returns base version components, ignoring an existing prerelease or build suffix. */
export function baseVersionParts(version) {
  const match = typeof version === "string" && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:[-+].*)?$/.exec(version);
  return match ? match.slice(1) : null;
}

/** Compares already validated, equally sized numeric version components. */
function compareParts(left, right) {
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Parses stable numeric version components using BigInt to avoid precision loss.
 *
 * @param {string} version - Stable semantic version in major.minor.patch format.
 * @returns {bigint[]} Numeric major, minor and patch components.
 * @throws {Error} If the version is not a canonical stable semantic version.
 */
export function stableParts(version) {
  if (typeof version !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Public releases require a stable version: ${version}`);
  }
  return version.split(".").map(BigInt);
}

/**
 * Orders canonical stable versions numerically, not lexicographically.
 *
 * @param {string} left - First version to compare.
 * @param {string} right - Second version to compare.
 * @returns {-1 | 0 | 1} Negative if left is older, zero if equal, or positive if newer.
 * @throws {Error} If either version is not a canonical stable semantic version.
 */
export function compareStableVersions(left, right) {
  return compareParts(stableParts(left), stableParts(right));
}

/**
 * Canonical major.minor.patch-dev.build.stageAttempt.jobAttempt version pattern.
 * Build and attempt IDs must be positive integers without leading zeros.
 */
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-dev\.([1-9]\d*)\.([1-9]\d*)\.([1-9]\d*)$/;

/**
 * Parses numeric internal version components using BigInt to preserve precision.
 *
 * @param {string} version - Internal development version.
 * @returns {bigint[]} Version, build and preparation attempt components.
 * @throws {Error} If the version does not match the canonical internal format.
 */
export function versionParts(version) {
  const match = typeof version === "string" && versionPattern.exec(version);
  if (!match) throw new Error("Expected a canonical internal development version");
  return match.slice(1).map(BigInt);
}

/**
 * Orders versions by base version, build ID, stage attempt and job attempt.
 *
 * @param {string} left - First internal version.
 * @param {string} right - Second internal version.
 * @returns {-1 | 0 | 1} Negative if left is older, zero if equal, or positive if newer.
 */
export function compareInternalVersions(left, right) {
  return compareParts(versionParts(left), versionParts(right));
}

/**
 * Creates major.minor.patch-dev.build.stageAttempt.jobAttempt, discarding existing suffixes.
 * For example, 0.1.0 becomes 0.1.0-dev.42.1.2 for build 42, stage 1 and job 2.
 *
 * @param {string} version - Original package version.
 * @param {NodeJS.ProcessEnv} env - Environment containing Azure DevOps build identifiers.
 * @returns {string} Generated internal prerelease version.
 * @throws {Error} If the package version or any required build identifier is invalid.
 */
export function internalVersion(version, env) {
  const base = baseVersionParts(version);
  if (!base) throw new Error(`Invalid package version: ${version}`);

  // Positive build and attempt IDs without leading zeros distinguish preparation retries.
  const ids = ["BUILD_BUILDID", "SYSTEM_STAGEATTEMPT", "SYSTEM_JOBATTEMPT"].map((name) => {
    const value = env[name];
    if (!/^[1-9]\d*$/.test(value ?? "")) throw new Error(`Missing or invalid ${name}`);
    return value;
  });

  return `${base.join(".")}-dev.${ids.join(".")}`;
}

/** Requires the Azure feature-branch build context before changing or publishing a version. */
export function validateAzureContext(env) {
  if (
    !/^true$/i.test(env.TF_BUILD ?? "") ||
    !/^refs\/heads\/features\/.+/.test(env.BUILD_SOURCEBRANCH ?? "") ||
    !/^[a-f0-9]{40}$/i.test(env.BUILD_SOURCEVERSION ?? "") ||
    !/^[1-9]\d*$/.test(env.BUILD_BUILDID ?? "")
  ) {
    throw new Error("Internal release requires an Azure feature-branch build");
  }
}
