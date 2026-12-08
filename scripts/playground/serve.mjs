/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Serves the assembled playground locally, including repository-specific base paths.
 * Path and symlink validation restrict file access to the site directory.
 */

import { createServer } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, resolve, relative, isAbsolute, sep } from "node:path";
import { isMain, playgroundDirectory } from "../shared/project.mjs";

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};

/**
 * Checks strict containment using platform-specific path semantics, including Windows drives.
 *
 * @param {string} parent - Absolute path of the parent directory.
 * @param {string} child - Absolute path to validate.
 * @returns {boolean} Whether the child path is contained within the parent directory.
 */
function contains(parent, child) {
  const path = relative(parent, child);
  return path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

/**
 * Creates an unstarted, read-only static server with path validation and disabled caching.
 *
 * @param {string | URL} [directory=playgroundDirectory] - Directory containing the assembled website.
 * @param {string} [base="/"] - URL base path, including leading and trailing slashes.
 * @returns {Promise<import("node:http").Server>} The configured HTTP server.
 * @throws {Error} If the base path is invalid or the assembled website is unavailable.
 */
export async function createPlaygroundServer(directory = playgroundDirectory, base = "/") {
  // Reject ambiguous base paths, including dot segments.
  if (!/^\/(?:[A-Za-z0-9._-]+\/)*$/.test(base) || base.split("/").some((part) => part === "." || part === "..")) {
    throw new Error("Invalid playground base path");
  }

  // Require a built site before accepting requests.
  const root = await realpath(directory);
  if (!(await stat(resolve(root, "index.html"))).isFile()) throw new Error("Missing assembled playground index.html");

  return createServer(async (req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { allow: "GET, HEAD" }).end();
        return;
      }

      // Decode before checking traversal segments, Windows separators and control characters.
      const raw = (req.url ?? "/").split("?", 1)[0];
      const pathname = decodeURIComponent(raw);

      if (
        !pathname.startsWith("/") ||
        pathname.startsWith("//") ||
        /[\\\x00-\x1f\x7f]/.test(pathname) ||
        pathname.split("/").some((part) => part === "." || part === "..")
      ) {
        res.writeHead(403).end("Forbidden");
        return;
      }

      // Honor the base path used by repository-specific GitHub Pages deployments.
      if (!pathname.startsWith(base)) {
        res.writeHead(404).end("Not found");
        return;
      }

      // Check containment before accessing the mapped file.
      const file = resolve(root, pathname.slice(base.length) || "index.html");
      if (!contains(root, file)) {
        res.writeHead(403).end("Forbidden");
        return;
      }

      // Check the real path too: a symlink may escape the site directory.
      const actual = await realpath(file);
      if (!contains(root, actual) || !(await stat(actual)).isFile()) {
        res.writeHead(403).end("Forbidden");
        return;
      }

      // Disable caching for development and prevent MIME sniffing.
      const content = await readFile(actual);
      res
        .writeHead(200, {
          "content-type": types[extname(file)] ?? "application/octet-stream",
          "content-length": content.length,
          "x-content-type-options": "nosniff",
          "cache-control": "no-store"
        })
        .end(req.method === "HEAD" ? undefined : content);
    } catch {
      // Do not expose filesystem paths or system diagnostics to clients.
      res.writeHead(404).end("Not found");
    }
  });
}

// Allow integration tests to import the server without starting a listener.
if (isMain(import.meta.url)) {
  if (process.argv.length !== 2) throw new Error("Usage: node scripts/playground/serve.mjs");

  const base = process.env.PLAYGROUND_BASE_PATH ?? "/";
  const port = Number(process.env.PORT ?? 4173);

  // Port zero selects an available port for isolated tests.
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new RangeError("PORT must be an integer from 0 to 65535");

  const server = await createPlaygroundServer(playgroundDirectory, base);

  // Restrict the development server to loopback.
  server.listen(port, "127.0.0.1", () => {
    console.log(`Playground: http://127.0.0.1:${server.address().port}${base}`);
  });
}
