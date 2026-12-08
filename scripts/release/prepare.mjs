/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Runs the canonical quality gate: build, library tests, release tests and package verification.
 * Release preparation additionally assembles the playground. Both modes accept --coverage.
 * Failures invalidate both publishable outputs while preserving reports.
 */

import { root, npmDirectory, playgroundDirectory } from "../shared/project.mjs";
import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { npm } from "../shared/npm.mjs";

const args = process.argv.slice(2);

if (new Set(args).size !== args.length || args.some((arg) => !["--coverage", "--check-only"].includes(arg))) {
  throw new Error("Usage: npm run check -- [--coverage] or npm run release:prepare -- [--coverage]");
}

const checkOnly = args.includes("--check-only");
const libraryArgs = args.includes("--coverage") ? ["--", "--coverage"] : [];

try {
  // Run each category once against the same compiled output.
  for (const command of [["build"], ["test:compiled", ...libraryArgs], ["test:release"], ["test:package"]]) {
    npm(["run", ...command], root, { stdio: "inherit" });
  }

  // Only release preparation needs the static website. Reuse the compiled output.
  if (!checkOnly) {
    execFileSync(process.execPath, ["scripts/playground/build.mjs"], { cwd: root, stdio: "inherit" });
  }
} catch (error) {
  // Invalidate both publication artifacts, preserving diagnostic reports.
  await Promise.all([npmDirectory, playgroundDirectory].map((path) => rm(path, { recursive: true, force: true })));

  throw error;
}
