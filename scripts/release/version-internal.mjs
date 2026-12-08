/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Assigns an Azure development version using the base version, build ID and preparation attempts.
 * Updates package.json and package-lock.json together before verification.
 */

import { root, isMain, readJson } from "../shared/project.mjs";
import { writeFile } from "node:fs/promises";
import { internalVersion, validateAzureContext } from "./versions.mjs";

// Keep imports side-effect-free for tests.
if (isMain(import.meta.url)) {
  validateAzureContext(process.env);

  const manifest = new URL("package.json", root);
  const lockfile = new URL("package-lock.json", root);

  const pkg = await readJson(manifest);
  const lock = await readJson(lockfile);

  // Reject stale lockfiles rather than silently repairing them during release preparation.
  if (lock.version !== pkg.version || lock.packages[""].version !== pkg.version) {
    throw new Error("Package and lockfile versions differ");
  }

  pkg.version = internalVersion(pkg.version, process.env);
  lock.version = lock.packages[""].version = pkg.version;

  await writeFile(manifest, JSON.stringify(pkg, null, 2) + "\n");
  await writeFile(lockfile, JSON.stringify(lock, null, 2) + "\n");

  console.log(`Internal version: ${pkg.version}`);
}
