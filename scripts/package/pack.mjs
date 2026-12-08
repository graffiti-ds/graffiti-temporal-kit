/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Packs the compiled library once, checks metadata, AGPL source and build files, then verifies
 * runtime exports and TypeScript declarations in an isolated offline consumer.
 * Only a successful check retains the exact tarball and manifest in artifacts/npm/.
 */

import { root, readJson, sha512, npmDirectory } from "../shared/project.mjs";
import { readFile, readdir, stat, mkdtemp, writeFile, rm, mkdir, copyFile, rename } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { installConsumer, runConsumerSmoke } from "../shared/consumer.mjs";
import { npm } from "../shared/npm.mjs";

// Resolve the installed TypeScript compiler from this ESM script.
const require = createRequire(import.meta.url);

const artifacts = fileURLToPath(new URL("artifacts/", root));

const output = resolve(fileURLToPath(npmDirectory));

if (process.argv.length !== 2) throw new Error("Usage: npm run test:package (no options)");

// Remove stale publication output before checking metadata.
await rm(output, { recursive: true, force: true });

const pkg = await readJson(new URL("package.json", root));

assert.equal(pkg.name, "@stuebersystems/graffiti-temporal-kit");
assert.match(pkg.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/);
assert.equal(pkg.license, "AGPL-3.0-only");
assert.equal(pkg.type, "module");
assert.match(
  await readFile(new URL("LICENSE", root), "utf8"),
  /^[ \t]*GNU AFFERO GENERAL PUBLIC LICENSE\r?\n[ \t]*Version 3, 19 November 2007\r?\n/
);

// Check root lockfile consistency without changing third-party metadata.
const lock = await readJson(new URL("package-lock.json", root));
assert.equal(lock.name, pkg.name, "Package and lockfile names differ");
assert.equal(lock.version, pkg.version, "Package and lockfile versions differ");
assert.equal(lock.packages[""].name, pkg.name, "Root lockfile package name differs");
assert.equal(lock.packages[""].version, pkg.version, "Root lockfile package version differs");
assert.equal(lock.packages[""].license, pkg.license, "Root lockfile license differs");

// Preserve the dependency-free, side-effect-free distribution contract.
assert.equal(pkg.sideEffects, false);

for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
  assert.deepEqual(pkg[field] ?? {}, {}, `Graffiti Temporal Kit must have no ${field}.`);
}

// Derive the required source inventory so new files cannot be silently omitted.
const sourceDirectory = new URL("src/", root);
const sourceFiles = [];

for (const entry of await readdir(sourceDirectory, { recursive: true, withFileTypes: true })) {
  if (entry.isFile()) {
    const path = join(entry.parentPath, entry.name);

    // Normalize path separators to match the platform-independent npm archive inventory.
    sourceFiles.push(`src/${relative(fileURLToPath(sourceDirectory), path).replaceAll("\\", "/")}`);
  }
}

assert.ok(sourceFiles.includes("src/index.ts"), "Missing source entry point");

/** Configuration and scripts required to rebuild the distributed library from its source. */
const buildFiles = ["tsconfig.json", "tsconfig.build.json", "scripts/build/clean.mjs", "scripts/shared/project.mjs"];

/** Required package metadata, documentation and licensing files. */
const rootFiles = ["LICENSE", "README.md", "CHANGELOG.md", "package.json"];

const requiredFiles = ["dist/index.js", "dist/index.d.ts", ...sourceFiles, ...buildFiles, ...rootFiles];

// Reject missing or empty distribution files before packing.
for (const path of requiredFiles) {
  assert.ok((await stat(new URL(path, root))).size > 0, `missing ${path}`);
}

/**
 * Normalizes array or object-shaped npm pack output and finds the expected package.
 *
 * @param {object | object[]} output - Parsed JSON output produced by npm pack.
 * @param {string} packageName - Name of the package to retrieve.
 * @returns {object} Metadata describing the generated package archive.
 * @throws {AssertionError} If the expected package cannot be found in the output.
 */
function getPackedPackage(output, packageName) {
  const entries = Array.isArray(output) ? output : output && typeof output === "object" ? Object.values(output) : [];
  const entry = entries.find((item) => item?.name === packageName);

  assert.ok(entry, `Unexpected npm pack output for ${packageName}: ${JSON.stringify(output)}`);

  return entry;
}

const temp = await mkdtemp(join(tmpdir(), "graffiti-package-"));

let packedSize;

let names;

let staging;

try {
  // Pack once without lifecycle scripts, which would rebuild the library.
  const packed = getPackedPackage(
    JSON.parse(npm(["pack", "--json", "--ignore-scripts", "--pack-destination", temp])),
    pkg.name
  );

  assert.ok(
    typeof packed.filename === "string" && packed.filename.length > 0,
    "npm pack must report a tarball filename."
  );

  const tarball = join(temp, packed.filename);
  packedSize = (await stat(tarball)).size;

  assert.ok(packedSize > 0, "The package tarball must not be empty.");

  // Validate the actual archive inventory rather than a separate dry run.
  assert.equal(packed.version, pkg.version);
  assert.ok(Array.isArray(packed.files), "npm pack must report package files.");

  names = packed.files.map((file) => file.path);

  for (const name of requiredFiles) {
    assert.ok(names.includes(name), `Missing packed file: ${name}`);
  }

  // Exclude tests, local configuration and other development resources from distribution.
  assert.ok(
    names.every((name) => name.startsWith("dist/") || requiredFiles.includes(name)),
    "Unexpected packed files"
  );

  // Compare independently calculated SHA-512 integrity with npm pack metadata.
  const integrity = sha512(await readFile(tarball));
  assert.equal(packed.integrity, integrity, "Archive integrity differs from npm pack metadata");

  await installConsumer(temp, tarball);

  // Compare installed source, build files and license byte for byte with the checkout.
  const installed = join(temp, "node_modules", ...pkg.name.split("/"));
  const installedPackage = await readJson(join(installed, "package.json"));

  assert.equal(installedPackage.license, pkg.license, "Installed package license differs");

  for (const name of [...sourceFiles, ...buildFiles, "LICENSE"]) {
    assert.deepEqual(
      await readFile(join(installed, name)),
      await readFile(new URL(name, root)),
      `Installed file differs from source: ${name}`
    );
  }

  // Compile the consumer fixtures outside the source checkout.
  const fixtures = new URL("tests/fixtures/consumer/", root);

  for (const name of ["consumer.ts", "tsconfig.node.json", "tsconfig.browser.json"]) {
    await copyFile(new URL(name, fixtures), join(temp, name));
  }

  await runConsumerSmoke(temp);

  // Allow an explicit compiler path for alternative verification environments.
  const compiler = process.env.TEMPORAL_KIT_TEST_TSC || require.resolve("typescript/bin/tsc");

  // Test both NodeNext and Bundler module resolution.
  for (const config of ["tsconfig.node.json", "tsconfig.browser.json"]) {
    execFileSync(process.execPath, [compiler, "-p", config], { cwd: temp, stdio: "inherit" });
  }

  // Prefer the CI revision; Git is optional for local source archives.
  let commit = process.env.GITHUB_SHA ?? process.env.BUILD_SOURCEVERSION;

  if (!commit) {
    const git = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
    commit = git.status === 0 ? git.stdout.trim() : null;
  }

  const manifest = { name: pkg.name, version: pkg.version, commit, integrity, size: packedSize };

  // Promote archive and manifest together only after verification succeeds.
  await mkdir(artifacts, { recursive: true });
  staging = await mkdtemp(join(artifacts, ".npm-"));

  await copyFile(tarball, join(staging, "package.tgz"));
  await writeFile(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  await rename(staging, output);
  staging = undefined;

  console.log(`Verified release archive: ${join(output, "package.tgz")}`);
} finally {
  // Remove temporary files without deleting the promoted release artifact.
  await rm(temp, { recursive: true, force: true });

  if (staging) await rm(staging, { recursive: true, force: true });
}

console.log(
  `Package verified: runtime exports and declarations verified, ${names.length} packed files, ${packedSize} compressed bytes.`
);
