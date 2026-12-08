/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *---------------------------------------------------------*/

/**
 * Publishes verified development archives to Azure Artifacts. Reads retry transient failures;
 * writes are attempted once and reconciled against registry metadata.
 * All writers must use the same Azure deployment environment lock.
 */

import { root, isMain, readJson, sha512, archive } from "../shared/project.mjs";
import { npmAsync } from "../shared/npm.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { verifyArtifact } from "../package/artifact.mjs";
import { retryRead, pollRegistry } from "./registry.mjs";
import { baseVersionParts, versionParts, compareInternalVersions, validateAzureContext } from "./versions.mjs";

/**
 * Accepts recognized HTTPS Azure Artifacts npm endpoints without embedded credentials,
 * queries, fragments or non-default ports. Normalizes the trailing slash.
 *
 * @param {string} value - Configured registry URL.
 * @returns {string} Validated registry URL with a trailing slash.
 * @throws {Error} If the URL is not a supported Azure Artifacts npm endpoint.
 */
export function internalRegistry(value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error("Expected an Azure Artifacts HTTPS npm registry URL");
  }

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.port ||
    !(url.hostname === "pkgs.dev.azure.com" || url.hostname.endsWith(".pkgs.visualstudio.com")) ||
    !/\/_packaging\/[^/]+\/npm\/registry\/?$/.test(url.pathname)
  ) {
    throw new Error("Expected an Azure Artifacts HTTPS npm registry URL");
  }

  return url.href.replace(/\/?$/, "/");
}

/**
 * Validates the Azure feature-branch build and the candidate base version and build ID.
 * Deployment retries must reuse the original preparation version, not their own attempt IDs.
 *
 * @param {{ version: string }} pkg - Original source package metadata.
 * @param {NodeJS.ProcessEnv} env - Azure DevOps environment variables.
 * @returns {string} Validated internal package version.
 * @throws {Error} If the build context or candidate version is invalid.
 */
export function validateInternalContext(pkg, env) {
  validateAzureContext(env);

  const candidate = env.INTERNAL_PACKAGE_VERSION;
  const parts = versionParts(candidate);
  const base = baseVersionParts(pkg.version);

  if (!base || base.join(".") !== parts.slice(0, 3).join(".") || parts[3] !== BigInt(env.BUILD_BUILDID)) {
    throw new Error("Internal artifact version does not match the source version or build ID");
  }

  return candidate;
}

/**
 * Extracts structured npm error codes without exposing raw private registry diagnostics.
 *
 * @param {object} error - Error returned by the npm subprocess.
 * @returns {string} Registry, transport or subprocess error code.
 */
function npmErrorCode(error) {
  for (const output of [error.stdout, error.stderr]) {
    try {
      const code = JSON.parse(output)?.error?.code;
      if (typeof code === "string") return code;
    } catch {
      // npm may return human-readable diagnostics instead of structured JSON.
    }
  }

  return error.killed ? "ETIMEDOUT" : String(error.code ?? "UNKNOWN");
}

/**
 * Creates an authenticated Azure npm client. The injected command runner provides credentials
 * and registry configuration. Only read operations are eligible for automatic retries.
 *
 * @param {object} options - Registry client dependencies.
 * @param {(args: string[]) => Promise<string>} options.run - Authenticated npm command runner.
 * @param {typeof sleep} [options.wait=sleep] - Retry delay function.
 * @returns {object} Internal registry client.
 */
export function createInternalRegistryClient({ run, wait = sleep }) {
  // Recognize explicit missing-version errors and sanitize private npm diagnostics.
  async function read(args, missingCodes = ["E404"]) {
    let output;
    try {
      output = await retryRead(() => run([...args, "--json"]), {
        wait,
        retryable: (error) => {
          const code = npmErrorCode(error);
          return (
            !missingCodes.includes(code) &&
            /^(?:E408|E429|E5\d\d|ETIMEDOUT|ESOCKETTIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH)$/.test(
              code
            )
          );
        }
      });
    } catch (error) {
      const code = npmErrorCode(error);
      if (missingCodes.includes(code)) return null;
      throw new Error(`Azure npm registry lookup failed (${code})`);
    }
    let value;
    try {
      value = JSON.parse(output);
    } catch {
      throw new Error("Invalid JSON from Azure npm registry");
    }
    if (value === null) throw new Error("Unexpected Azure npm registry response");
    return value;
  }

  // npm 12 wraps view results in an array; older releases return a single object.
  async function readView(args, message) {
    const value = await read(args, ["E404", "ETARGET"]);
    if (value === null) return null;
    const entry = Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(message);
    return entry;
  }

  return {
    /** Reads exact-version metadata, downloading the archive if SHA-512 is unavailable. */
    async exact(candidate) {
      const value = await readView(
        ["view", `${candidate.name}@${candidate.version}`],
        "Unexpected Azure npm version metadata"
      );

      if (value === null) return null;

      if (
        value?.name !== candidate.name ||
        value?.version !== candidate.version ||
        !value.dist ||
        typeof value.dist !== "object"
      ) {
        throw new Error("Unexpected Azure npm version metadata");
      }

      if (typeof value.dist.integrity === "string" && value.dist.integrity.startsWith("sha512-")) {
        return value;
      }

      // Use a dedicated cache to obtain the registry archive rather than reuse cached bytes.
      const directory = await mkdtemp(join(tmpdir(), "temporal-kit-registry-"));

      try {
        const packed = await read(
          [
            "pack",
            `${candidate.name}@${candidate.version}`,
            "--ignore-scripts",
            "--pack-destination",
            directory,
            "--cache",
            join(directory, "cache")
          ],
          []
        );

        // npm 12 returns an object keyed by package name instead of an array.
        const entries = Array.isArray(packed)
          ? packed
          : packed && typeof packed === "object" && Object.keys(packed).length === 1 &&
              Object.hasOwn(packed, candidate.name)
            ? [packed[candidate.name]]
            : [];
        const entry = entries.length === 1 ? entries[0] : null;

        // Reject mismatched metadata and filenames that could escape the temporary directory.
        if (
          entry?.name !== candidate.name ||
          entry?.version !== candidate.version ||
          typeof entry.filename !== "string" ||
          basename(entry.filename) !== entry.filename ||
          !entry.filename.endsWith(".tgz")
        ) {
          throw new Error("Unexpected downloaded Azure npm archive metadata");
        }

        // Hash the downloaded archive rather than trusting a weaker digest or recreating it.
        const bytes = await readFile(join(directory, entry.filename));
        if (!bytes.length) throw new Error("Downloaded Azure npm archive is empty");

        const integrity = sha512(bytes);

        return { ...value, dist: { ...value.dist, integrity } };
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },

    /** Reads the version referenced by the dev tag, or null if absent. */
    async dev(candidate) {
      const value = await readView(
        ["view", `${candidate.name}@dev`, "name", "version"],
        "Unexpected Azure npm dev metadata"
      );

      if (value === null) return null;
      if (value?.name !== candidate.name) throw new Error("Unexpected Azure npm dev metadata");

      versionParts(value.version);

      return value.version;
    },

    // Disable lifecycle scripts to publish the exact verified tarball.
    publish: () => run(["publish", fileURLToPath(archive), "--tag", "dev", "--ignore-scripts", "--json"]),

    // Repair an interrupted deployment without republishing its immutable archive.
    tag: (candidate) => run(["dist-tag", "add", `${candidate.name}@${candidate.version}`, "dev", "--json"])
  };
}

/**
 * Rejects conflicting archive bytes for an immutable published version.
 *
 * @param {object} candidate - Internal release candidate with expected integrity.
 * @param {object | null} exact - Existing registry version metadata.
 * @throws {Error} If the existing archive does not match the candidate.
 */
function checkIntegrity(candidate, exact) {
  if (exact && exact.dist.integrity !== candidate.integrity) {
    throw new Error("Internal package archive integrity mismatch");
  }
}

/**
 * Publishes or retags once, then reconciles ambiguous responses against registry metadata.
 * Never deliberately moves dev backwards. All writers must share an Azure environment lock.
 *
 * @param {object} candidate - Verified internal release candidate.
 * @param {object} client - Authenticated internal registry client.
 * @param {object} [options] - Optional publication dependencies.
 * @param {typeof sleep} [options.wait=sleep] - Delay function used during registry reconciliation.
 * @param {typeof console.warn} [options.warn=console.warn] - Diagnostic warning handler.
 * @returns {Promise<"superseded" | "existing" | "retagged" | "published">} Publication outcome.
 * @throws {Error} If archive integrity or the final registry state cannot be confirmed.
 */
export async function publishInternal(candidate, client, { wait = sleep, warn = console.warn } = {}) {
  versionParts(candidate.version);

  const existing = await client.exact(candidate);
  checkIntegrity(candidate, existing);

  const current = await client.dev(candidate);

  // Never deliberately move the dev tag backwards or republish an identical version.
  if (current && compareInternalVersions(current, candidate.version) > 0) return "superseded";
  if (existing && current === candidate.version) return "existing";

  // A tag referencing a missing package version indicates inconsistent registry state.
  if (!existing && current === candidate.version) {
    throw new Error("dev tag references missing internal version");
  }

  // Publish a new version or repair the tag of an existing identical archive. Record write failures
  // for reconciliation rather than immediately retrying them.
  let writeFailure;

  try {
    if (existing) await client.tag(candidate);
    else await client.publish(candidate);
  } catch (error) {
    writeFailure = npmErrorCode(error);
  }

  // Reconcile the write through read-only polling, preserving a newer dev tag.
  const status = await pollRegistry(async () => {
    const exact = await client.exact(candidate);
    checkIntegrity(candidate, exact);
    const dev = await client.dev(candidate);
    if (dev && compareInternalVersions(dev, candidate.version) > 0) {
      if (!exact) throw new Error("dev advanced concurrently; candidate publication not confirmed");
      return "superseded";
    }
    if (exact && dev === candidate.version) {
      if (writeFailure) {
        warn("Azure npm write returned an error, but registry metadata confirms the archive and dev tag.");
      }
      return existing ? "retagged" : "published";
    }
  }, { wait });
  if (status) return status;

  // Leave the verified artifact available for a deployment retry. Do not generate another package
  // version or attempt an additional uncontrolled registry write.
  throw new Error(
    `Internal package or dev tag could not be confirmed${writeFailure ? ` (npm write: ${writeFailure})` : ""}; retry deployment with the same artifact`
  );
}

// Keep module imports free of publication side effects for automated tests.
if (isMain(import.meta.url)) {
  const env = process.env;

  const pkg = await readJson(new URL("package.json", root));
  const version = validateInternalContext(pkg, env);
  const registry = internalRegistry(env.AZA_REGISTRY_URL);

  // Require the caller to supply authenticated npm configuration; never manage credentials here.
  if (!env.npm_execpath || !env.NPM_CONFIG_USERCONFIG) {
    throw new Error("Authenticated npm configuration required");
  }

  const candidate = await verifyArtifact(root, env, version);

  const client = createInternalRegistryClient({
    run: async (args) => {
      // Recheck the archive immediately before invoking npm.
      if (args[0] === "publish") await verifyArtifact(root, env, version);

      // Prefer fresh registry metadata; the client, not npm, controls retry behavior.
      const { stdout } = await npmAsync(
        [...args, "--registry", registry, "--prefer-online", "--fetch-retries=0"],
        root,
        { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }
      );

      return stdout;
    }
  });

  const status = await publishInternal(candidate, client);

  console.log(`${candidate.name}@${candidate.version}: ${status}`);
}
