/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Publishes verified stable archives from the official main-branch GitHub workflow using OIDC.
 * Stale or ineligible releases are skipped; ambiguous writes are reconciled without retrying publication.
 */

import { root, isMain, archive } from "../shared/project.mjs";
import { execFileSync } from "node:child_process";
import { npm } from "../shared/npm.mjs";
import { fileURLToPath } from "node:url";
import { registry, releaseEligibility, verifyPublished } from "./public-registry.mjs";
import { verifyArtifact } from "../package/artifact.mjs";

/**
 * Checks the source revision and eligibility before a single publication attempt.
 * Successful npm writes require no registry polling; metadata reconciles ambiguous failures.
 *
 * @param {object} manifest - Verified release manifest containing package identity and integrity.
 * @param {object} options - Publication dependencies.
 * @param {function} options.eligible - Determines whether the candidate is eligible for publication.
 * @param {function} options.isCurrent - Checks whether the source revision is still current.
 * @param {function} options.publish - Publishes the verified npm archive.
 * @param {function} options.verify - Confirms archive and tag only after an npm publication error.
 * @param {typeof console.warn} [options.warn=console.warn] - Diagnostic warning handler.
 * @returns {Promise<"stale" | "existing" | "older" | "published">} Publication outcome.
 * @throws {Error} If release eligibility is invalid or publication cannot be confirmed.
 */
export async function publishPublic(manifest, { eligible, isCurrent, publish, verify, warn = console.warn }) {
  // Avoid unnecessary registry operations for workflow runs that have been superseded.
  if (!(await isCurrent())) return "stale";

  const decision = await eligible(manifest);

  // Warn if a version is reused with different bytes; npm versions cannot be overwritten.
  if (decision.status === "existing") {
    if (decision.metadata.dist?.integrity !== manifest.integrity) {
      warn(
        "::warning::This version already exists with different archive bytes. If library code changed, bump the version. npm publication skipped."
      );
    }
    return "existing";
  }

  // Reject older release candidates and unexpected eligibility decisions.
  if (decision.status === "older") return "older";
  if (decision.status !== "publish") throw new Error("Unknown release eligibility decision");

  // Main may advance while registry metadata is retrieved.
  if (!(await isCurrent())) return "stale";

  // Trust a successful npm exit code: registry processing may continue asynchronously.
  try {
    await publish();
  } catch (failure) {
    // A failed response may still represent a committed write. Reconcile without republishing.
    try {
      await verify(manifest);
    } catch (error) {
      throw new AggregateError([failure, error], "npm publish failed and publication could not be confirmed");
    }

    warn("npm publish returned an error, but registry metadata confirms the exact archive and latest tag.");
  }

  return "published";
}

// Keep module imports free of publication side effects for automated tests.
if (isMain(import.meta.url)) {
  const env = process.env;

  // Only official main-branch pushes and manual runs can publish publicly.
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_REPOSITORY !== "graffiti-ds/graffiti-temporal-kit" ||
    env.GITHUB_REF !== "refs/heads/main" ||
    !["push", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) ||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? "")
  )
    throw new Error("Public publishing requires the official main-branch GitHub workflow");

  if (!env.npm_execpath) throw new Error("Run through npm run publish:public");

  const manifest = await verifyArtifact(root, env);

  const status = await publishPublic(manifest, {
    eligible: releaseEligibility,

    // Check remote HEAD because a delayed or retried workflow may have an older checkout.
    isCurrent: () => {
      const output = execFileSync("git", ["ls-remote", "--exit-code", "origin", "refs/heads/main"], {
        cwd: root,
        encoding: "utf8",
        timeout: 30_000
      }).trim();

      const match = /^([a-f0-9]{40})\s+refs\/heads\/main$/.exec(output);
      if (!match) throw new Error("Cannot establish current main revision");

      return match[1] === env.GITHUB_SHA;
    },

    publish: async () => {
      // Recheck the archive immediately before invoking npm.
      await verifyArtifact(root, env);

      // Disable lifecycle scripts and automatic retries to publish the verified archive at most once.
      npm(
        [
          "publish",
          fileURLToPath(archive),
          "--access",
          "public",
          "--tag",
          "latest",
          "--registry",
          registry,
          "--ignore-scripts",
          "--fetch-retries=0"
        ],
        root,
        { stdio: "inherit", timeout: 180_000 }
      );
    },

    verify: verifyPublished
  });

  // Stale and older releases are expected skips, not workflow failures.
  if (status === "stale" || status === "older") {
    console.warn(
      `::warning::npm publication skipped: ${status === "stale" ? "commit is no longer main HEAD" : "version is not newer than latest"}.`
    );
  }

  console.log(`${manifest.name}@${manifest.version}: ${status}`);
}
