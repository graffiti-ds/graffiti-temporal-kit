/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Assembles the static playground from the compiled library using relative URLs.
 * On failure, removes the incomplete site so it cannot be deployed.
 */

import { root, playgroundDirectory } from "../shared/project.mjs";
import { copyFile, cp, mkdir, rm, stat, writeFile } from "node:fs/promises";

const site = playgroundDirectory;

const assets = new URL("playground/", site);

// Remove the previous website to prevent stale resources from surviving between builds.
await rm(site, { recursive: true, force: true });

try {
  // Compilation belongs to the caller; fail before copying an incomplete build.
  await stat(new URL("dist/index.js", root));

  await mkdir(assets, { recursive: true });
  await copyFile(new URL("playground/index.html", root), new URL("index.html", site));

  // Use native browser modules without a bundler.
  for (const name of ["playground.js", "style.css"]) {
    await copyFile(new URL(`playground/${name}`, root), new URL(name, assets));
  }

  // Preserve module paths; declarations are not needed by the browser.
  await cp(new URL("dist/", root), new URL("dist/", site), {
    recursive: true,
    filter: (source) => !source.endsWith(".d.ts")
  });

  // Disable Jekyll processing so GitHub Pages serves the generated website unchanged.
  await writeFile(new URL(".nojekyll", site), "");
} catch (error) {
  // Remove incomplete deployment artifacts and propagate the original build error.
  await rm(site, { recursive: true, force: true });
  throw error;
}

console.log("Playground built in artifacts/playground/");
