/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Verifies the static HTTP server used for local playground development and testing.
 *
 * Tests cover resource delivery, repository-specific mount paths, HTTP methods,
 * response headers, directory access restrictions and protection against path
 * traversal and symbolic links pointing outside the served directory.
 *
 * Each test uses an isolated temporary directory and a dynamically assigned port,
 * avoiding interference with existing playground instances or parallel tests.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPlaygroundServer } from "../../scripts/playground/serve.mjs";

/**
 * Creates an isolated playground server with representative static resources.
 *
 * The fixture contains an HTML document, an ECMAScript module and a private file
 * outside the served directory. The private file is used to verify that requests
 * cannot escape the configured document root.
 *
 * Temporary files and the HTTP server are cleaned up automatically after the test.
 *
 * @param {import("node:test").TestContext} t - Test context for registering cleanup hooks.
 * @param {string} [base="/"] - URL path under which the playground is mounted.
 * @returns {Promise<object>} HTTP request helper and temporary directory paths.
 */
async function fixture(t, base = "/") {
  const directory = await mkdtemp(join(tmpdir(), "temporal-playground-"));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const site = join(directory, "site");

  await mkdir(join(site, "dist"), { recursive: true });
  await writeFile(join(site, "index.html"), "<h1>Playground</h1>");
  await writeFile(join(site, "dist", "index.js"), "export const value = 42;");
  await writeFile(join(directory, "secret.txt"), "private");

  // Bind exclusively to the loopback interface and let the operating system
  // select an available port to avoid conflicts with other test instances.
  const server = await createPlaygroundServer(site, base);

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  t.after(() => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))));

  /**
   * Sends an HTTP request to the temporary playground server.
   *
   * Raw HTTP request paths are used instead of the Fetch API because URL normalization
   * could resolve encoded traversal sequences before they reach the server.
   *
   * @param {string} path - Raw HTTP request path.
   * @param {string} [method="GET"] - HTTP request method.
   * @returns {Promise<object>} Response status, headers and decoded body.
   */
  const get = (path, method = "GET") =>
    new Promise((resolve, reject) => {
      const req = request({ hostname: "127.0.0.1", port: server.address().port, path, method }, (res) => {
        let body = "";

        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });

        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
        res.on("error", reject);
      });

      req.on("error", reject);
      req.end();
    });

  return { get, site, directory };
}

// Exercise both root-level hosting and repository-specific hosting, as used
// during local development and GitHub Pages deployment respectively.
for (const base of ["/", "/graffiti.temporal-kit/"]) {
  test(`assembled playground serves correct resources under ${base}`, async (t) => {
    const { get } = await fixture(t, base);

    // Verify that the mount path resolves to the default HTML document.
    const html = await get(base);

    assert.equal(html.status, 200);
    assert.equal(html.body, "<h1>Playground</h1>");
    assert.match(html.headers["content-type"], /^text\/html/);

    // Query parameters must not interfere with static resource resolution.
    const js = await get(`${base}dist/index.js?cache=off`);

    assert.equal(js.status, 200);
    assert.equal(js.body, "export const value = 42;");
    assert.match(js.headers["content-type"], /^text\/javascript/);

    // Disable caching during development and prevent MIME type sniffing.
    assert.equal(js.headers["cache-control"], "no-store");
    assert.equal(js.headers["x-content-type-options"], "nosniff");

    // HEAD requests must return resource metadata without transmitting the body.
    const head = await get(`${base}dist/index.js`, "HEAD");

    assert.equal(head.status, 200);
    assert.equal(head.body, "");
    assert.equal(Number(head.headers["content-length"]), js.body.length);

    // Reject unsupported HTTP methods, missing resources and directory listings.
    assert.equal((await get(base, "POST")).status, 405);
    assert.equal((await get(`${base}missing`)).status, 404);
    assert.equal((await get(`${base}dist/`)).status, 403);

    // Resources must not be accessible outside the configured URL mount path.
    if (base !== "/") assert.equal((await get("/dist/index.js")).status, 404);
  });
}

// Verify that malicious or malformed request paths cannot expose files outside
// the configured document root, including through symbolic links.
test("playground rejects traversal, malformed paths and symlinks outside the site", async (t) => {
  const { get, site, directory } = await fixture(t, "/project/");

  // Exercise literal and percent-encoded traversal, encoded path separators,
  // Windows-style backslashes and null characters.
  for (const path of [
    "../secret.txt",
    "%2e%2e/secret.txt",
    "..%2fsecret.txt",
    "%2e%2e%5csecret.txt",
    "%00",
    "%5csecret.txt",
    "%2f../secret.txt"
  ]) {
    const response = await get(`/project/${path}`);

    assert.equal(response.status, 403, path);

    // An error response must never contain the protected file's contents.
    assert.ok(!response.body.includes("private"));
  }

  // Malformed percent encoding must produce a controlled HTTP response.
  assert.equal((await get("/project/%ZZ")).status, 404);

  // A symbolic link inside the document root must not provide access to an
  // external file, even when the requested URL contains no traversal sequences.
  try {
    await symlink(join(directory, "secret.txt"), join(site, "escape.txt"), "file");
  } catch (error) {
    // Symbolic link creation may be unavailable on some hosts, particularly
    // Windows runners without the required privileges.
    if (!["EPERM", "EACCES", "ENOSYS"].includes(error.code)) throw error;

    t.diagnostic("Symlink assertion unavailable on this host");
    return;
  }

  assert.equal((await get("/project/escape.txt")).status, 403);
});

// Reject invalid server configuration during initialization rather than starting
// a server with an ambiguous mount path or a nonexistent document root.
test("playground rejects invalid mount paths and missing site directories", async () => {
  for (const base of ["relative", "/../", "/./", "/project", "//"]) {
    await assert.rejects(createPlaygroundServer("missing-site", base), /Invalid playground base path/);
  }

  await assert.rejects(createPlaygroundServer("missing-site"), { code: "ENOENT" });
});
