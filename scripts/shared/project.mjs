/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Shared project paths, JSON loading, entry-point detection and archive integrity utilities.
 */

import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

/**
 * Project root resolved relative to this module, independently of the working directory.
 */
export const root = new URL("../../", import.meta.url);

/** Directory containing the verified npm archive and its release manifest. */
export const npmDirectory = new URL("artifacts/npm/", root);

/** Directory containing the assembled static playground website. */
export const playgroundDirectory = new URL("artifacts/playground/", root);

/** Location of the verified npm package archive used for testing and publication. */
export const archive = new URL("package.tgz", npmDirectory);

/**
 * Checks whether this module is the entry point, so importing scripts has no CLI side effects.
 *
 * @param {string} url - Module URL, typically provided by import.meta.url.
 * @returns {boolean} Whether the module is the program entry point.
 */
export function isMain(url) {
  return Boolean(process.argv[1] && url === pathToFileURL(process.argv[1]).href);
}

/**
 * Loads a UTF-8 JSON file, propagating filesystem and parsing errors.
 *
 * @param {string | URL} path - Path or file URL of the JSON file.
 * @returns {Promise<any>} The parsed JSON value.
 */
export async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

/**
 * Calculates a SHA-512 digest in the SRI format used by npm registry metadata.
 *
 * @param {Uint8Array} bytes - Binary content to hash.
 * @returns {string} Base64-encoded SHA-512 digest prefixed with "sha512-".
 */
export function sha512(bytes) {
  return `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
}
