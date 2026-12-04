/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Removes the generated dist directory before a build.
 *
 * Recursive removal is restricted to the package dist location and ignores an already-missing
 * directory.
 */
import { rm } from "node:fs/promises";

await rm(new URL("../dist/", import.meta.url), {
  recursive: true,
  force: true,
});
