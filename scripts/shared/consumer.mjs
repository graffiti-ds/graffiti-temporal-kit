/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/** Shared offline installation and smoke testing of an actual npm archive. */
import { root } from "./project.mjs";
import { npm } from "./npm.mjs";
import { execFileSync } from "node:child_process";
import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Creates a minimal independent ESM consumer and installs the supplied archive.
 * Callers own the temporary directory and are responsible for its cleanup.
 * Strict engine checking is enabled for dedicated runtime compatibility tests.
 */
export async function installConsumer(directory, tarball, { engineStrict = false } = {}) {
  await writeFile(join(directory, "package.json"), JSON.stringify({ private: true, type: "module" }));
  npm([
    "install", "--offline", ...(engineStrict ? ["--engine-strict"] : []),
    "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock",
    tarball instanceof URL ? fileURLToPath(tarball) : tarball
  ], directory, { stdio: "inherit" });
}

/** Executes the public API fixture against the installed package, not the source tree. */
export async function runConsumerSmoke(directory) {
  await copyFile(new URL("tests/fixtures/consumer/consumer.mjs", root), join(directory, "consumer.mjs"));
  execFileSync(process.execPath, [join(directory, "consumer.mjs")], { cwd: directory, stdio: "inherit" });
}
