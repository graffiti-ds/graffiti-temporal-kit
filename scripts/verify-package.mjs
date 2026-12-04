/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Verifies that the library is ready to be published as an npm package.
 *
 * The verification covers:
 *
 * - Package metadata and licensing.
 * - Compiled JavaScript and TypeScript declarations.
 * - Availability of all expected public exports.
 * - Package resolution through the npm package name.
 * - Inclusion of required files and exclusion of development-only files.
 * - Installation and execution in an independent consumer project.
 * - TypeScript compatibility without additional dependencies.
 *
 * The library must be built before running this script. All temporary files are removed after
 * verification, even if a check fails.
 */

import { readFile, stat, mkdtemp, writeFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";

// Create a CommonJS-compatible require function to resolve the TypeScript compiler from within this
// ECMAScript module.

const require = createRequire(import.meta.url);

/*
 * Package configuration
 *
 * Locate the project root relative to this script and read the package manifest, independently of
 * the current working directory.
 */

const root = new URL("../", import.meta.url);
const pkg = JSON.parse(await readFile(new URL("package.json", root), "utf8"));

/*
 * Package metadata
 *
 * Verify the package name, version format, license and ECMAScript module configuration. Also ensure
 * that the license file contains the expected MIT license heading.
 */

assert.equal(pkg.name, "@stuebersystems/graffiti-datetime-format");
assert.match(pkg.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/);
assert.equal(pkg.license, "MIT");
assert.equal(pkg.type, "module");
assert.match(await readFile(new URL("LICENSE", root), "utf8"), /^MIT License\r?\n/);

/*
 * Dependency and tree-shaking requirements
 *
 * The library must not introduce runtime dependencies into consuming applications. The sideEffects
 * flag allows bundlers to remove unused modules when optimizing application bundles.
 */

assert.equal(pkg.sideEffects, false);
assert.deepEqual(pkg.dependencies ?? {}, {}, "DateTimeFormat must have no runtime dependencies.");

/*
 * Required package files
 *
 * Ensure that the compiled JavaScript entry point, TypeScript declarations, license and README
 * exist and are not empty.
 */

for (const path of ["dist/index.js", "dist/index.d.ts", "LICENSE", "README.md"]) {
  assert.ok((await stat(new URL(path, root))).size > 0, `missing ${path}`);
}

/*
 * Public API
 *
 * Import the compiled library and verify that every expected public function is available as a
 * named export.
 *
 * This detects missing or incorrectly configured exports before the package is published.
 */

const api = await import("../dist/index.js");

for (const name of [
  "formatRelativeTime",
  "formatRelativeDate",
  "formatFriendlyTime",
  "formatDate",
  "formatTime",
  "formatDateTime",
  "formatDateRange",
  "formatTimeRange",
  "formatDateTimeRange",
  "formatDuration",
  "formatElapsedTime",
  "formatCountdown",
  "formatMonth",
  "formatWeekday",
  "formatTimeZone",
  "formatUtcOffset",
  "formatCalendarWeek",
  "formatQuarter",
  "formatAge",
  "getNextRefreshAt",
  "createDateTimeFormatter",
  "getRuntimeCapabilities",
  "getLocaleCapabilities"
]) {
  assert.equal(typeof api[name], "function", `public export ${name}`);
}

/*
 * Package name resolution
 *
 * Start a separate Node.js process and import the library by its npm package name instead of its
 * compiled file path.
 *
 * This verifies package self-reference resolution through the exports configuration in
 * package.json. A simple German date formatting example also confirms that the imported library
 * works as expected.
 */

const consumer = execFileSync(
  process.execPath,
  [
    "--input-type=module",
    "-e",
    `import { createDateTimeFormatter } from '@stuebersystems/graffiti-datetime-format';
   if (createDateTimeFormatter({locale:'de-DE',timeZone:'UTC'}).date('2026-12-03') !== '3. Dezember 2026') process.exit(1);`
  ],
  { cwd: root, encoding: "utf8" }
);

assert.equal(consumer, "");

/**
 * Executes an npm command and returns its standard output.
 *
 * Runs npm through its JavaScript entry point using the current Node.js executable. This avoids
 * platform-specific command wrappers such as npm.cmd on Windows and provides consistent behavior
 * across operating systems.
 *
 * The script must be started through npm so that the npm_execpath environment variable identifies
 * the npm entry point.
 *
 * @param args - Command-line arguments passed to npm.
 * @param cwd - Working directory of the npm process. Defaults to the project root.
 * @returns The standard output produced by npm as a string.
 * @throws If the npm entry point is unavailable or the command fails.
 */
function npm(args, cwd = root) {
  const cli = process.env.npm_execpath;
  if (!cli) {
    throw new Error("Run package verification through npm run test:package");
  }
  return execFileSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8"
  });
}

/**
 * Retrieves the metadata of a specific package from npm pack output.
 *
 * Different npm versions may return package metadata as an array or as an object keyed by package
 * name. This function normalizes both formats and locates the entry for the requested package.
 *
 * @param output - Parsed JSON output produced by npm pack.
 * @param packageName - Name of the package to retrieve.
 * @returns The metadata entry for the requested package.
 * @throws If the requested package cannot be found in the output.
 */
function getPackedPackage(output, packageName) {
  const entries = Array.isArray(output) ? output : output && typeof output === "object" ? Object.values(output) : [];
  const entry = entries.find((item) => item?.name === packageName);

  assert.ok(entry, `Unexpected npm pack output for ${packageName}: ${JSON.stringify(output)}`);
  return entry;
}

/*
 * Package contents
 *
 * Ask npm which files would be included in the published package.
 *
 * Dry-run mode reports the package contents without creating a tarball. Lifecycle scripts are
 * disabled because the library has already been built and no additional build steps are required.
 */

const dryRun = getPackedPackage(JSON.parse(npm(["pack", "--dry-run", "--json", "--ignore-scripts"])), pkg.name);

assert.ok(Array.isArray(dryRun.files), "npm pack dry run must report package files.");
const names = dryRun.files.map((file) => file.path);

/*
 * Required distribution files
 *
 * Ensure that the package contains the compiled JavaScript entry point, TypeScript declarations and
 * license required by consumers.
 */

assert.ok(names.includes("dist/index.js") && names.includes("dist/index.d.ts"));
assert.ok(names.includes("LICENSE"));

/*
 * Development-only files
 *
 * Ensure that source files, automated tests, playground resources and development scripts are
 * excluded from the published package.
 *
 * Consumers only need the compiled library and its accompanying distribution files.
 */

assert.ok(
  !names.some(
    (name) =>
      name.startsWith("tests/") ||
      name.startsWith("playground/") ||
      name.startsWith("src/") ||
      name.startsWith("scripts/")
  )
);

/*
 * Independent consumer verification
 *
 * Create a temporary project outside the library's repository and install the actual npm package
 * into it.
 *
 * Unlike package self-reference resolution, this verifies the same installation and import process
 * that a consuming application would use. It also detects missing distribution files and undeclared
 * dependencies.
 */

const temp = await mkdtemp(join(tmpdir(), "graffiti-package-"));
let packedSize;

try {
  /*
   * Create the package archive
   *
   * Build the npm tarball in the temporary directory and verify that npm reports a valid filename
   * and that the archive is not empty.
   *
   * Record its compressed size for the final verification report.
   */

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

  /*
   * Install the package
   *
   * Initialize a minimal private ECMAScript module project and install the locally generated
   * tarball.
   *
   * Offline mode ensures that the installation does not require network access. Lifecycle scripts,
   * security audits and funding messages are disabled because they are unnecessary for this
   * verification.
   */

  await writeFile(join(temp, "package.json"), JSON.stringify({ private: true, type: "module" }));

  npm(["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], temp);

  /*
   * Verify JavaScript compatibility
   *
   * Create and execute a minimal JavaScript application that imports the installed package and
   * formats a German calendar date.
   *
   * This confirms that the installed package can be resolved and used successfully in an
   * independent Node.js application.
   */

  const example = `
    import { createDateTimeFormatter } from '${pkg.name}';
    const f = createDateTimeFormatter({locale:'de-DE',timeZone:'UTC'});
    if (f.date('2026-12-03') !== '3. Dezember 2026') throw new Error('Unexpected date');
    if (f.elapsedTime(125_000) !== '2:05') throw new Error('Unexpected compact elapsed time');
    if (f.elapsedTime(125_000, { hours: '2-digit' }) !== '00:02:05') throw new Error('Unexpected padded elapsed time');
  `;

  await writeFile(join(temp, "consumer.mjs"), example);

  execFileSync(process.execPath, [join(temp, "consumer.mjs")], { cwd: temp });

  /*
   * Verify TypeScript compatibility
   *
   * Extend the JavaScript example with a typed result and a structural calendar date input.
   *
   * This confirms that the published TypeScript declarations are available, can be resolved
   * correctly and describe the public API.
   */

  await writeFile(
    join(temp, "consumer.ts"),
    example +
      `
      const result: string = f.date({year: 2026, month: 12, day: 3});
      const elapsed: string = f.elapsedTime(125_000, { hours: 'numeric' });
      // @ts-expect-error Unsupported hours policy.
      f.elapsedTime(125_000, { hours: 'always' });
      // @ts-expect-error Removed option.
      f.elapsedTime(125_000, { padHours: true });
      `
  );

  /*
   * Resolve the TypeScript compiler from the library's development dependencies rather than
   * installing it into the consumer project.
   *
   * The DTF_TEST_TSC environment variable optionally allows an alternative compiler to be used for
   * compatibility testing.
   */

  const compiler = process.env.DTF_TEST_TSC || require.resolve("typescript/bin/tsc");

  /*
   * Type-check the consumer application using strict TypeScript settings and Node.js-compatible
   * module resolution.
   *
   * No JavaScript files are generated. The consumer project does not install Temporal or any other
   * additional dependencies, ensuring that the library's public declarations can be used
   * independently.
   */

  execFileSync(
    process.execPath,
    [compiler, "--noEmit", "--strict", "--module", "NodeNext", "--target", "ES2022", "consumer.ts"],
    { cwd: temp, stdio: "inherit" }
  );
} finally {
  /*
   * Clean up temporary files
   *
   * Remove the temporary consumer project, installed package and tarball, regardless of whether all
   * verification checks succeeded.
   */

  await rm(temp, { recursive: true, force: true });
}

/*
 * Verification summary
 *
 * Report the number of named runtime exports, distribution files and compressed package size.
 *
 * This message is displayed only if all previous verification checks have completed successfully.
 */

console.log(
  `Package verified: ${Object.keys(api).length} named runtime exports, ${names.length} packed files, ${packedSize} compressed bytes.`
);
