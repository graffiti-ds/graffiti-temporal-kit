/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Tests the verified npm archive in an isolated offline consumer at a supported Node.js runtime.
 * Runs the public API fixture, unit tests and native Temporal tests without dev dependencies.
 */

import { root, archive } from "../shared/project.mjs";
import { execFileSync } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyArtifact } from "../package/artifact.mjs";
import { installConsumer, runConsumerSmoke } from "../shared/consumer.mjs";
import { unitTests } from "./library.mjs";

// Use the calling npm CLI, including on Windows.
const cli = process.env.npm_execpath;
if (!cli) throw new Error("Run installed package verification through npm run test:installed");

const manifest = await verifyArtifact(root);

const temp = await mkdtemp(join(tmpdir(), "temporal-kit-installed-"));

try {
  await installConsumer(temp, archive, { engineStrict: true });
  await runConsumerSmoke(temp);

  // Recreate dist from the installed archive because unit tests import relative paths.
  await cp(join(temp, "node_modules", ...manifest.name.split("/"), "dist"), join(temp, "dist"), { recursive: true });

  await cp(new URL("tests/unit/", root), join(temp, "tests", "unit"), { recursive: true });
  await cp(new URL("tests/helpers/", root), join(temp, "tests", "helpers"), { recursive: true });

  execFileSync(process.execPath, ["--test", unitTests], { cwd: temp, stdio: "inherit" });

  // Filter native Temporal cases so the polyfill is never loaded in this offline consumer.
  await mkdir(join(temp, "tests", "integration"), { recursive: true });
  await copyFile(new URL("tests/integration/temporal.test.mjs", root), join(temp, "tests", "integration", "temporal.test.mjs"));
  execFileSync(process.execPath, ["--test", "--test-name-pattern=^native ", "tests/integration/temporal.test.mjs"], {
    cwd: temp,
    stdio: "inherit"
  });

  console.log(`Installed ${manifest.name}@${manifest.version} verified on Node.js ${process.version}`);
} finally {
  // Remove the isolated consumer without modifying the checkout or release archive.
  await rm(temp, { recursive: true, force: true });
}
