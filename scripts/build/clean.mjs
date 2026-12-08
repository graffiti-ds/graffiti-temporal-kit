/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Removes generated files. The --build mode invalidates compiled and publishable output
 * while preserving test reports; the default mode also removes all reports.
 */

import { root, npmDirectory, playgroundDirectory } from "../shared/project.mjs";
import { rm } from "node:fs/promises";

const buildOnly = process.argv[2] === "--build";

// Reject unsupported arguments before deleting files.
if (process.argv.length > (buildOnly ? 3 : 2)) throw new Error("Usage: clean.mjs [--build]");

const dist = new URL("dist/", root);

// A rebuild invalidates both publishable artifacts; full cleanup also deletes reports.
const paths = buildOnly ? [dist, npmDirectory, playgroundDirectory] : [dist, new URL("artifacts/", root)];

await Promise.all(paths.map((path) => rm(path, { recursive: true, force: true })));
