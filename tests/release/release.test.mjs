/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Verifies the release infrastructure used for public and internal npm publication.
 *
 * Tests cover version generation, release eligibility, registry communication,
 * publication reconciliation, archive integrity, release preparation and installed
 * package verification.
 *
 * Registry responses and npm subprocesses are simulated to avoid network access,
 * authentication requirements and modifications to actual npm registries.
 *
 * Filesystem operations are performed in isolated temporary projects, ensuring that
 * tests cannot interfere with existing build output or prepared release artifacts.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { internalVersion, compareStableVersions } from "../../scripts/release/versions.mjs";
import {
  readVersion,
  releaseEligibility,
  verifyPublished
} from "../../scripts/release/public-registry.mjs";
import { publishPublic } from "../../scripts/release/publish-public.mjs";
import { verifyArtifact } from "../../scripts/package/artifact.mjs";

/** Representative Azure DevOps build and preparation attempt identifiers. */
const env = { BUILD_BUILDID: "42", SYSTEM_STAGEATTEMPT: "1", SYSTEM_JOBATTEMPT: "2" };

/** Package identity shared by release and registry fixtures. */
const pkg = { name: "@stuebersystems/graffiti-temporal-kit", version: "0.2.0" };

// Verify that internal versions incorporate preparation attempts, replace existing prerelease
// identifiers and reject invalid source versions or missing Azure build metadata.
test("Internal releases have unique versions including retry attempts", () => {
  assert.equal(internalVersion("0.2.0", env), "0.2.0-dev.42.1.2");
  assert.equal(internalVersion("0.2.0-beta.1", env), "0.2.0-dev.42.1.2");
  assert.notEqual(internalVersion("0.2.0", env), internalVersion("0.2.0", { ...env, SYSTEM_JOBATTEMPT: "3" }));
  assert.throws(() => internalVersion("0.2.0", {}), /BUILD_BUILDID/);
  assert.throws(() => internalVersion("bad", env), /Invalid package version/);
});

/** Creates a registry response representing an unpublished package version or missing tag. */
const missing = () => new Response(null, { status: 404 });

/** Creates representative npm registry metadata with configurable version and integrity. */
const metadata = (version = pkg.version, integrity = "sha512-test") => ({ ...pkg, version, dist: { integrity } });

/**
 * Creates a simulated public npm registry backed by an ordered sequence of responses.
 *
 * Each request consumes one response. Error instances simulate transport failures,
 * while Response objects represent successful or unsuccessful HTTP requests.
 *
 * Requested URLs and retry delays are recorded so tests can verify request ordering,
 * retry limits and exponential backoff without performing actual network operations.
 *
 * @param {...(Response | Error)} responses - Ordered simulated registry responses.
 * @returns {object} Request and delay functions together with their recorded calls.
 */
function registryResponses(...responses) {
  const urls = [];
  const delays = [];

  return {
    urls,
    delays,
    wait: async (delay) => delays.push(delay),

    request: async (url) => {
      urls.push(url);

      // Detect unexpected additional requests, including uncontrolled retries.
      assert.ok(responses.length, "Unexpected registry request");

      const response = responses.shift();

      if (response instanceof Error) throw response;

      return response;
    }
  };
}

// Verify numeric semantic version ordering, including values beyond the safe integer
// range of JavaScript numbers. Public publication accepts only canonical stable versions.
test("Stable version ordering is numeric and rejects noncanonical versions", () => {
  assert.equal(compareStableVersions("0.10.0", "0.9.9"), 1);
  assert.equal(compareStableVersions("1.0.0", "1.0.0"), 0);
  assert.equal(compareStableVersions("1.0.0", "2.0.0"), -1);
  assert.equal(compareStableVersions("9007199254740993.0.0", "9007199254740992.0.0"), 1);

  for (const version of ["01.2.3", "1.2.3-beta", "1.2.3+build", "1.2", null]) {
    assert.throws(() => compareStableVersions(version, "1.2.3"), /stable version/);
  }
});

// Verify publication eligibility against the exact package version and the latest tag.
// Existing versions and candidates older than latest must not be published again.
test("Public eligibility allows new stable versions, skips existing and older versions", async () => {
  const first = registryResponses(missing(), missing());

  assert.equal((await releaseEligibility(pkg, first)).status, "publish");

  // Verify correct URL encoding of scoped npm package names and lookup ordering.
  assert.deepEqual(first.urls, [
    "https://registry.npmjs.org/%40stuebersystems%2Fgraffiti-temporal-kit/0.2.0",
    "https://registry.npmjs.org/%40stuebersystems%2Fgraffiti-temporal-kit/latest"
  ]);

  assert.equal((await releaseEligibility(pkg, registryResponses(Response.json(metadata())))).status, "existing");

  assert.equal(
    (await releaseEligibility(pkg, registryResponses(missing(), Response.json(metadata("0.1.9"))))).status,
    "publish"
  );

  assert.equal(
    (await releaseEligibility(pkg, registryResponses(missing(), Response.json(metadata("0.3.0"))))).status,
    "older"
  );

  // Internal development versions are never eligible for public stable publication.
  await assert.rejects(releaseEligibility({ ...pkg, version: "0.2.0-dev.42" }), /stable version/);
});

// Registry lookups must recover from temporary failures without treating permanent
// errors or malformed metadata as evidence that a package version is unpublished.
test("Registry reads retry transport and transient HTTP errors, but fail closed otherwise", async () => {
  const transient = registryResponses(
    new Error("network"),
    new Response(null, { status: 429 }),
    new Response(null, { status: 503 }),
    Response.json(metadata())
  );

  // Verify the exact number of requests and the exponential backoff sequence.
  assert.deepEqual(await readVersion(pkg.name, pkg.version, transient), metadata());
  assert.equal(transient.urls.length, 4);
  assert.deepEqual(transient.delays, [1000, 2000, 4000]);

  // Authorization failures must terminate immediately without additional requests.
  const permanent = registryResponses(new Response(null, { status: 403 }));

  await assert.rejects(readVersion(pkg.name, pkg.version, permanent), /HTTP 403/);
  assert.equal(permanent.urls.length, 1);
  assert.deepEqual(permanent.delays, []);

  // A malformed successful response is not a transient transport failure.
  const invalidJson = registryResponses(new Response("not json"));

  await assert.rejects(readVersion(pkg.name, pkg.version, invalidJson), SyntaxError);
  assert.equal(invalidJson.urls.length, 1);
  assert.deepEqual(invalidJson.delays, []);

  // Persistent transient failures must eventually exhaust the retry limit.
  await assert.rejects(
    readVersion(
      pkg.name,
      pkg.version,
      registryResponses(...Array.from({ length: 4 }, () => new Response(null, { status: 503 })))
    ),
    /HTTP 503/
  );

  // Registry metadata must identify the exact requested package version.
  await assert.rejects(readVersion(pkg.name, pkg.version, registryResponses(Response.json({}))), /Unexpected/);

  await assert.rejects(
    readVersion(pkg.name, pkg.version, registryResponses(Response.json(metadata("0.3.0")))),
    /Unexpected/
  );
});

// Publication is confirmed only when both the exact package version and the latest tag
// reference the expected archive. Allow bounded polling for registry propagation.
test("Registry confirmation waits for propagation and checks both version and latest integrity", async () => {
  const candidate = { ...pkg, integrity: "sha512-test" };

  // Simulate delayed visibility of the published version, followed by delayed
  // propagation of the latest distribution tag.
  const propagation = registryResponses(
    missing(),
    Response.json(metadata()),
    Response.json(metadata("0.1.0")),
    Response.json(metadata()),
    Response.json(metadata())
  );

  await verifyPublished(candidate, propagation);
  assert.deepEqual(propagation.delays, [2000, 4000]);

  // Reject an archive whose integrity differs from the verified release candidate.
  await assert.rejects(
    verifyPublished(candidate, registryResponses(Response.json(metadata(pkg.version, "wrong")))),
    /integrity mismatch/
  );

  // The latest tag must also reference metadata with the expected archive integrity.
  await assert.rejects(
    verifyPublished(
      candidate,
      registryResponses(Response.json(metadata()), Response.json(metadata(pkg.version, "wrong")))
    ),
    /integrity mismatch/
  );

  // Detect another publication advancing the latest tag during confirmation.
  await assert.rejects(
    verifyPublished(candidate, registryResponses(Response.json(metadata()), Response.json(metadata("0.3.0")))),
    /advanced concurrently/
  );

  // Fail when the registry cannot confirm publication within the allowed attempts.
  await assert.rejects(
    verifyPublished(candidate, registryResponses(...Array.from({ length: 6 }, missing))),
    /not confirmed/
  );
});

// Verify that stale workflows, previously published versions and superseded releases
// cannot perform registry writes or trigger post-publication verification.
test("Public publishing never writes on stale, existing or older releases", async () => {
  const manifest = { ...pkg, integrity: "sha512-test" };
  const forbidden = () => assert.fail("Unexpected publication");
  const warnings = [];

  const base = {
    isCurrent: async () => true,
    publish: forbidden,
    verify: forbidden,
    warn: (warning) => warnings.push(warning)
  };

  assert.equal(await publishPublic(manifest, { ...base, isCurrent: async () => false, eligible: forbidden }), "stale");
  assert.equal(await publishPublic(manifest, { ...base, eligible: async () => ({ status: "older" }) }), "older");

  // An existing version with identical archive bytes is an expected no-op.
  assert.equal(
    await publishPublic(manifest, { ...base, eligible: async () => ({ status: "existing", metadata: metadata() }) }),
    "existing"
  );

  assert.equal(warnings.length, 0);

  // An existing version with different archive bytes must remain immutable.
  // Emit a warning indicating that a new package version may be required.
  assert.equal(
    await publishPublic(manifest, {
      ...base,
      eligible: async () => ({ status: "existing", metadata: metadata(pkg.version, "different") })
    }),
    "existing"
  );

  assert.equal(warnings.length, 1);

  // Simulate main advancing during eligibility checks. The second revision check
  // must prevent publication even though the candidate was initially eligible.
  let checks = 0;

  assert.equal(
    await publishPublic(manifest, {
      ...base,
      isCurrent: async () => ++checks === 1,
      eligible: async () => ({ status: "publish" })
    }),
    "stale"
  );
});

// A successful npm exit code is sufficient: never wait for registry propagation on success.
test("Successful public publication performs one write without registry confirmation", async () => {
  const manifest = { ...pkg, integrity: "sha512-test" };
  let writes = 0;

  assert.equal(
    await publishPublic(manifest, {
      eligible: async () => ({ status: "publish" }),
      isCurrent: async () => true,
      publish: async () => {
        writes++;
      },
      verify: () => assert.fail("Unexpected registry confirmation after successful publication"),
      warn: () => assert.fail("Unexpected publication warning")
    }),
    "published"
  );
  assert.equal(writes, 1);
});

// A failed npm response is reconciled through read-only metadata checks, never another write.
test("Public publication reconciles ambiguous failures without retrying writes", async () => {
  const manifest = { ...pkg, integrity: "sha512-test" };
  const failure = new Error("lost response");
  const verificationFailure = new Error("not found");
  const warnings = [];
  let writes = 0;
  let verifications = 0;

  const base = {
    eligible: async () => ({ status: "publish" }),
    isCurrent: async () => true,
    publish: async () => {
      writes++;
      throw failure;
    },
    verify: async (value) => {
      verifications++;
      assert.equal(value, manifest);
    },
    warn: (warning) => warnings.push(warning)
  };

  // Registry metadata may confirm a committed write despite the failed npm response.
  assert.equal(await publishPublic(manifest, base), "published");
  assert.equal(writes, 1);
  assert.equal(verifications, 1);
  assert.equal(warnings.length, 1);

  // Preserve both failures when registry metadata cannot confirm publication.
  await assert.rejects(
    publishPublic(manifest, {
      ...base,
      verify: async () => {
        verifications++;
        throw verificationFailure;
      }
    }),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.match(error.message, /could not be confirmed/);
      assert.deepEqual(error.errors, [failure, verificationFailure]);
      return true;
    }
  );

  assert.equal(writes, 2);
  assert.equal(verifications, 2);
  assert.equal(warnings.length, 1);
});

// Verify release artifact identity, source revision, compressed size and SHA-512
// integrity using a minimal isolated project and representative archive bytes.
test("Artifact validation rejects tampering, missing files, wrong identity and stale revisions", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "temporal-kit-integrity-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const project = pathToFileURL(root + "/");
  const bytes = Buffer.from("archive bytes");

  const manifest = {
    ...pkg,
    commit: "abc",
    size: bytes.length,
    integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`
  };

  await mkdir(join(root, "artifacts/npm"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify(pkg));

  const archive = join(root, "artifacts/npm/package.tgz");
  const manifestPath = join(root, "artifacts/npm/manifest.json");
  const writeManifest = (value) => writeFile(manifestPath, JSON.stringify(value));

  await writeFile(archive, bytes);
  await writeManifest(manifest);

  // Both supported CI environments must recognize a matching source revision.
  assert.deepEqual(await verifyArtifact(project, { GITHUB_SHA: "abc" }), manifest);
  assert.deepEqual(await verifyArtifact(project, { BUILD_SOURCEVERSION: "abc" }), manifest);

  // Reject artifacts from another revision and CI environments without revision metadata.
  await assert.rejects(verifyArtifact(project, { GITHUB_SHA: "other" }), /revision mismatch/);
  await assert.rejects(verifyArtifact(project, { GITHUB_ACTIONS: "true" }), /Missing expected CI/);

  // An artifact version must match package.json unless an explicit expected version
  // is provided, as required for internally generated prerelease versions.
  await writeManifest({ ...manifest, version: "0.3.0" });

  await assert.rejects(verifyArtifact(project, {}), /identity/);

  assert.deepEqual(await verifyArtifact(project, { BUILD_SOURCEVERSION: "abc" }, "0.3.0"), {
    ...manifest,
    version: "0.3.0"
  });

  await assert.rejects(verifyArtifact(project, {}, "0.4.0"), /identity/);

  // Reject inconsistent archive sizes independently of the integrity identifier.
  await writeManifest({ ...manifest, size: 1 });
  await assert.rejects(verifyArtifact(project, {}), /integrity mismatch/);

  // Modify the archive without changing its length to exercise SHA-512 verification.
  await writeManifest(manifest);
  await writeFile(archive, Buffer.from("Archive bytes"));

  await assert.rejects(verifyArtifact(project, {}), /integrity mismatch/);

  // A manifest without its corresponding archive is not a valid release artifact.
  await rm(archive);
  await assert.rejects(verifyArtifact(project, {}), { code: "ENOENT" });
});

/**
 * Creates an isolated project for testing release script execution and cleanup.
 *
 * The fixture copies the actual development scripts and creates representative
 * compilation output, npm archives, playground files and diagnostic reports.
 *
 * Existing output allows tests to verify that failed preparation invalidates
 * stale publication artifacts without removing unrelated diagnostic reports.
 *
 * @param {import("node:test").TestContext} t - Test context for registering cleanup.
 * @returns {Promise<string>} Temporary project root directory.
 */
async function releaseFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "temporal-kit-release-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  await cp(new URL("../../scripts/", import.meta.url), join(root, "scripts"), { recursive: true });

  for (const [directory, file] of [
    ["dist", "index.js"],
    ["artifacts/npm", "package.tgz"],
    ["artifacts/playground", "index.html"],
    ["artifacts/reports/browser", "report.txt"]
  ]) {
    await mkdir(join(root, directory), { recursive: true });
    await writeFile(join(root, directory, file), "old output");
  }

  return root;
}

/**
 * Executes a development script inside an isolated test project.
 *
 * Uses the current Node.js executable and captures process output so tests can
 * inspect exit status and diagnostics without affecting the working project.
 *
 * A custom environment can redirect npm execution to a simulated npm CLI.
 *
 * @param {string} root - Temporary project root directory.
 * @param {string} script - Script path relative to the project's scripts directory.
 * @param {string[]} [args=[]] - Command-line arguments passed to the script.
 * @param {NodeJS.ProcessEnv} [env=process.env] - Environment supplied to the subprocess.
 * @returns {import("node:child_process").SpawnSyncReturns<string>} Subprocess result.
 * @throws {Error} If the subprocess cannot be started.
 */
function runScript(root, script, args = [], env = process.env) {
  const result = spawnSync(process.execPath, [join(root, "scripts", script), ...args], {
    cwd: root,
    env,
    encoding: "utf8"
  });

  if (result.error) throw result.error;

  return result;
}

/**
 * Asserts that a filesystem path no longer exists.
 *
 * Requiring ENOENT distinguishes successful cleanup from unrelated filesystem errors.
 *
 * @param {string} path - File or directory expected to be absent.
 * @returns {Promise<void>} Resolves when the absence of the path is confirmed.
 */
async function assertMissing(path) {
  await assert.rejects(stat(path), { code: "ENOENT" });
}

// The pure version function is testable locally, but changing package metadata requires Azure CI.
test("Internal version CLI only modifies metadata in a valid Azure feature build", async (t) => {
  const root = await releaseFixture(t);
  const packagePath = join(root, "package.json");
  const lockPath = join(root, "package-lock.json");
  const lock = { name: pkg.name, version: pkg.version, packages: { "": { ...pkg } } };
  const originalPackage = JSON.stringify(pkg);
  const originalLock = JSON.stringify(lock);
  await writeFile(packagePath, originalPackage);
  await writeFile(lockPath, originalLock);

  const azure = {
    ...process.env,
    TF_BUILD: "True",
    BUILD_SOURCEBRANCH: "refs/heads/features/test",
    BUILD_SOURCEVERSION: "a".repeat(40),
    BUILD_BUILDID: "42",
    SYSTEM_STAGEATTEMPT: "1",
    SYSTEM_JOBATTEMPT: "2"
  };

  for (const invalid of [
    { TF_BUILD: "false" },
    { BUILD_SOURCEBRANCH: "refs/heads/main" },
    { BUILD_SOURCEVERSION: "bad" },
    { BUILD_BUILDID: "" },
    { SYSTEM_JOBATTEMPT: "0" }
  ]) {
    const result = runScript(root, "release/version-internal.mjs", [], { ...azure, ...invalid });
    assert.notEqual(result.status, 0);
    assert.equal(await readFile(packagePath, "utf8"), originalPackage);
    assert.equal(await readFile(lockPath, "utf8"), originalLock);
  }

  const result = runScript(root, "release/version-internal.mjs", [], azure);
  assert.equal(result.status, 0, result.stderr);
  const version = `${pkg.version}-dev.42.1.2`;
  assert.equal(JSON.parse(await readFile(packagePath, "utf8")).version, version);
  const updatedLock = JSON.parse(await readFile(lockPath, "utf8"));
  assert.equal(updatedLock.version, version);
  assert.equal(updatedLock.packages[""].version, version);
});

// Verify the shared library runner's ordinary and coverage modes without real library dependencies.
test("Library runner executes both categories and writes coverage only when requested", async (t) => {
  const root = await releaseFixture(t);
  for (const category of ["unit", "integration"]) {
    const directory = join(root, "tests", category);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "sample.test.mjs"), `
      import { test } from 'node:test';
      test('${category} marker', () => {});
    `);
  }

  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;

  const normal = runScript(root, "test/library.mjs", [], env);
  assert.equal(normal.status, 0, normal.stderr);
  assert.match(normal.stdout, /unit marker/);
  assert.match(normal.stdout, /integration marker/);
  const report = join(root, "artifacts/reports/coverage/report.txt");
  await assertMissing(report);

  const coverage = runScript(root, "test/library.mjs", ["--coverage"], env);
  assert.equal(coverage.status, 0, coverage.stderr);
  assert.match(await readFile(report, "utf8"), /unit marker/);
  assert.match(await readFile(report, "utf8"), /integration marker/);
  assert.notEqual(runScript(root, "test/library.mjs", ["--unknown"], env).status, 0);
});

// Build-specific cleanup must invalidate compilation and publication output while
// preserving diagnostic reports. Full cleanup must remove all generated artifacts.
test("Build cleanup invalidates release artifacts but retains reports", async (t) => {
  const root = await releaseFixture(t);

  const result = runScript(root, "build/clean.mjs", ["--build"]);

  assert.equal(result.status, 0, result.stderr);

  for (const path of ["dist", "artifacts/npm", "artifacts/playground"]) await assertMissing(join(root, path));

  assert.ok((await stat(join(root, "artifacts/reports/browser/report.txt"))).isFile());

  const clean = runScript(root, "build/clean.mjs");

  assert.equal(clean.status, 0, clean.stderr);
  await assertMissing(join(root, "artifacts"));
});

// Package verification must invalidate an older npm archive before validating
// package metadata, preventing accidental publication of stale output after failure.
test("Package verification removes old output even when metadata validation fails", async (t) => {
  const root = await releaseFixture(t);

  await writeFile(join(root, "package.json"), JSON.stringify({ name: "wrong-package" }));

  const result = runScript(root, "package/pack.mjs");

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /wrong-package/);
  await assertMissing(join(root, "artifacts/npm"));
});

// A failed quality gate must invalidate both publishable outputs, even when
// compilation and earlier verification steps completed successfully.
test("Failed release preparation removes both publishable outputs", async (t) => {
  const root = await releaseFixture(t);
  const fakeNpm = join(root, "npm.mjs");

  // Simulate npm commands, record their execution order and fail the release tests.
  await writeFile(
    fakeNpm,
    `
    import { appendFile } from 'node:fs/promises';
    const command = process.argv[3];
    await appendFile('commands', command + '\\n');
    if (command === 'test:release') process.exit(1);
  `
  );

  const result = runScript(root, "release/prepare.mjs", [], { ...process.env, npm_execpath: fakeNpm });

  assert.notEqual(result.status, 0);

  // Package verification must not run after an earlier verification step fails.
  assert.equal(await readFile(join(root, "commands"), "utf8"), "build\ntest:compiled\ntest:release\n");

  await assertMissing(join(root, "artifacts/npm"));
  await assertMissing(join(root, "artifacts/playground"));

  // Diagnostic reports remain available for investigating the failed preparation.
  assert.ok((await stat(join(root, "artifacts/reports/browser/report.txt"))).isFile());
});

// Exercise both normal and coverage-enabled verification. Each quality gate must
// compile once and execute every required test category exactly once.
for (const coverage of [false, true]) {
  test(`Verification runs each category once (${coverage ? "with coverage" : "without coverage"})`, async (t) => {
    const root = await releaseFixture(t);
    const fakeNpm = join(root, "npm.mjs");

    const expected = ["build", coverage ? "test:compiled -- --coverage" : "test:compiled", "test:release", "test:package"];

    // Simulate successful npm commands and produce representative compilation
    // and package output without invoking the real compiler or package manager.
    await writeFile(
      fakeNpm,
      `
      import assert from 'node:assert/strict';
      import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
      const [action, command, ...args] = process.argv.slice(2);
      assert.equal(action, 'run');
      const invocation = [command, ...args].join(' ');
      assert.ok(${JSON.stringify(expected)}.includes(invocation));
      await appendFile('commands', invocation + '\\n');
      if (command === 'build') {
        await rm('artifacts/playground', { recursive: true, force: true });
        await rm('artifacts/npm', { recursive: true, force: true });
        await writeFile('dist/index.js', 'verified build');
      }
      if (command === 'test:package') {
        await mkdir('artifacts/npm', { recursive: true });
        await writeFile('artifacts/npm/package.tgz', 'verified archive');
      }
    `
    );

    // Create the static resources required by the actual playground assembly script.
    await mkdir(join(root, "playground"));

    for (const name of ["index.html", "playground.js", "style.css"]) {
      await writeFile(join(root, "playground", name), name);
    }

    const env = { ...process.env, npm_execpath: fakeNpm };
    const args = coverage ? ["--coverage"] : [];
    const expectedLog = expected.join("\n") + "\n";

    // The local quality gate prepares the archive but does not assemble a website.
    const check = runScript(root, "release/prepare.mjs", ["--check-only", ...args], env);

    assert.equal(check.status, 0, check.stderr);
    assert.equal(await readFile(join(root, "commands"), "utf8"), expectedLog);
    assert.ok((await stat(join(root, "artifacts/npm/package.tgz"))).isFile());

    await assertMissing(join(root, "artifacts/playground"));
    await rm(join(root, "commands"));

    // Full release preparation must reuse the verified compilation output and
    // assemble a GitHub Pages-compatible playground without another build.
    const result = runScript(root, "release/prepare.mjs", args, env);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(await readFile(join(root, "commands"), "utf8"), expectedLog);
    assert.equal(await readFile(join(root, "artifacts/playground/dist/index.js"), "utf8"), "verified build");
    assert.ok((await stat(join(root, "artifacts/playground/.nojekyll"))).isFile());

    // A later assembly error must invalidate the archive as well, even after verification succeeds.
    await rm(join(root, "commands"));
    await rm(join(root, "playground/style.css"));

    const failed = runScript(root, "release/prepare.mjs", args, env);

    assert.notEqual(failed.status, 0);
    assert.equal(await readFile(join(root, "commands"), "utf8"), expectedLog);

    await assertMissing(join(root, "artifacts/npm"));
    await assertMissing(join(root, "artifacts/playground"));
  });
}

// Installed-package verification must operate exclusively on the verified archive.
// It must execute consumer, unit and native Temporal tests without using the
// original compilation output or requiring the Temporal polyfill.
test("Installed package verification stages only archive files and cleans the consumer", async (t) => {
  const root = await releaseFixture(t);
  const bytes = Buffer.from("archive bytes");

  // Prepare an archive and matching release manifest for integrity verification.
  await writeFile(join(root, "package.json"), JSON.stringify(pkg));
  await writeFile(join(root, "artifacts/npm/package.tgz"), bytes);

  await writeFile(
    join(root, "artifacts/npm/manifest.json"),
    JSON.stringify({
      ...pkg,
      commit: null,
      size: bytes.length,
      integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`
    })
  );

  for (const directory of ["tests/fixtures/consumer", "tests/unit", "tests/helpers", "tests/integration"]) {
    await mkdir(join(root, directory), { recursive: true });
  }

  // Verify that the independent consumer can resolve the installed npm package
  // through its public package name.
  await writeFile(
    join(root, "tests/fixtures/consumer/consumer.mjs"),
    `
    import assert from 'node:assert/strict';
    import value from '${pkg.name}';
    assert.equal(value, 'installed');
  `
  );

  // Verify that existing unit tests execute against the staged package output
  // rather than the original project's dist directory.
  await writeFile(
    join(root, "tests/unit/installed.test.mjs"),
    `
    import assert from 'node:assert/strict';
    import { test } from 'node:test';
    import value from '../../dist/index.js';
    test('installed output', () => assert.equal(value, 'installed'));
  `
  );

  // The installed runner must execute native tests without loading the polyfill.
  // A marker confirms execution, while the deliberately failing polyfill test
  // detects incorrect test selection.
  const nativeMarker = join(root, "native-tested");

  await writeFile(
    join(root, "tests/integration/temporal.test.mjs"),
    `
    import assert from 'node:assert/strict';
    import { test } from 'node:test';
    import value from '../../dist/index.js';
    import { writeFile } from 'node:fs/promises';
    test('native installed Temporal output', async () => {
      assert.equal(value, 'installed');
      await writeFile(${JSON.stringify(nativeMarker)}, 'native executed');
    });
    test('polyfill is not installed', () => assert.fail('Unexpected polyfill test'));
  `
  );

  const marker = join(root, "consumer-path");
  const fakeNpm = join(root, "npm.mjs");

  // Simulate installation of the exact verified tarball. Validate all required
  // npm arguments, record the temporary consumer directory and create a minimal
  // installed package with a recognizable export.
  await writeFile(
    fakeNpm,
    `
    import assert from 'node:assert/strict';
    import { mkdir, writeFile } from 'node:fs/promises';
    import { join } from 'node:path';
    assert.deepEqual(process.argv.slice(2), ['install', '--offline', '--engine-strict', '--ignore-scripts',
      '--no-audit', '--no-fund', '--no-package-lock', ${JSON.stringify(join(root, "artifacts/npm/package.tgz"))}]);
    await writeFile(${JSON.stringify(marker)}, process.cwd());
    const target = join('node_modules', '${pkg.name}');
    await mkdir(join(target, 'dist'), { recursive: true });
    await writeFile(join(target, 'package.json'), JSON.stringify({ type: 'module', exports: './dist/index.js' }));
    await writeFile(join(target, 'dist/index.js'), "export default 'installed';");
  `
  );

  const env = { ...process.env, npm_execpath: fakeNpm };

  // Remove inherited CI revision metadata and Node.js test-runner context so the
  // subprocess behaves like an independent local verification environment.
  for (const key of ["GITHUB_SHA", "GITHUB_ACTIONS", "BUILD_SOURCEVERSION", "TF_BUILD", "NODE_TEST_CONTEXT"])
    delete env[key];

  const result = runScript(root, "test/installed.mjs", [], env);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Installed .* verified/);

  // Confirm native test execution, preservation of the original build output
  // and removal of the temporary consumer after successful verification.
  assert.equal(await readFile(nativeMarker, "utf8"), "native executed");
  assert.equal(await readFile(join(root, "dist/index.js"), "utf8"), "old output");

  await assertMissing(await readFile(marker, "utf8"));

  // Simulate a failed installation to ensure temporary consumer cleanup also
  // occurs when verification terminates before executing any library tests.
  await writeFile(
    fakeNpm,
    `import { writeFile } from 'node:fs/promises';
    await writeFile(${JSON.stringify(marker)}, process.cwd()); process.exit(1);`
  );

  assert.notEqual(runScript(root, "test/installed.mjs", [], env).status, 0);

  await assertMissing(await readFile(marker, "utf8"));
});
