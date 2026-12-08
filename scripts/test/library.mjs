/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/** Runs compiled library tests, optionally collecting native Node.js coverage. */
import { root, isMain } from "../shared/project.mjs";
import { mkdir, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";

export const unitTests = "tests/unit/*.test.mjs";
export const integrationTests = "tests/integration/*.test.mjs";

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((arg) => arg !== "--coverage")) {
    throw new Error("Usage: npm test -- [--coverage] or npm run test:compiled -- [--coverage]");
  }

  const options = [];
  if (args.includes("--coverage")) {
    const directory = new URL("artifacts/reports/coverage/", root);
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true });
    options.push(
      "--experimental-test-coverage",
      "--test-coverage-include=dist/**/*.js",
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      "--test-reporter=spec",
      "--test-reporter-destination=artifacts/reports/coverage/report.txt"
    );
  }

  const result = spawnSync(process.execPath, ["--test", ...options, unitTests, integrationTests], {
    cwd: root,
    stdio: "inherit"
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
