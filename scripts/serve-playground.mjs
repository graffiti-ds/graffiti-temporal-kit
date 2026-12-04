/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Starts a lightweight HTTP server for the local playground.
 *
 * Serves the playground's HTML, CSS and JavaScript files, along with the compiled library from the
 * dist directory. This allows the playground to demonstrate the library directly in the browser
 * without requiring a bundler or development framework.
 *
 * Access is restricted to the playground and dist directories. The server is intended for local
 * development only and must not be used as a production web server.
 */

import { createServer } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, resolve, relative, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * Project root
 *
 * Determine the absolute path of the project root relative to this script, independently of the
 * current working directory.
 */

const root = resolve(fileURLToPath(new URL("../", import.meta.url)));

/*
 * Content types
 *
 * Map supported file extensions to their HTTP content types so that the browser interprets HTML,
 * CSS, JavaScript and source maps correctly.
 */

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

/*
 * Server port
 *
 * Use port 4173 by default. Allow an alternative port to be specified through the PORT environment
 * variable.
 *
 * Port 0 lets the operating system automatically select an available port, which is particularly
 * useful for automated integration tests.
 */

const port = Number(process.env.PORT ?? 4173);

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new RangeError("PORT must be an integer from 0 to 65535");
}

/*
 * Allowed resource directories
 *
 * Only files within the top-level playground and dist directories may be served.
 *
 * Store both the absolute directory path and its canonical file system path. Resolving symbolic
 * links allows subsequent access checks to detect files that point outside the permitted
 * directories.
 *
 * Both directories must exist before the server can start.
 */

const roots = await Promise.all(
  ["playground", "dist"].map(async (name) => {
    const path = resolve(root, name);
    return { path, real: await realpath(path) };
  }),
);

/**
 * Determines whether a path is located inside a given directory.
 *
 * Uses relative path segments rather than simple string comparisons. This prevents similarly named
 * directories from being incorrectly recognized as children of the permitted directory.
 *
 * The parent directory itself is not considered a child.
 *
 * @param parent - Absolute path of the parent directory.
 * @param child - Absolute path to check.
 * @returns True if the child is located inside the parent directory.
 */
function contains(parent, child) {
  const path = relative(parent, child);

  return (
    path !== "" &&
    path !== ".." &&
    !path.startsWith(`..${sep}`) &&
    !isAbsolute(path)
  );
}

/*
 * HTTP request handling
 *
 * Create an HTTP server that processes incoming requests asynchronously. Each request is translated
 * into a local file path, validated against the allowed directories and served with the appropriate
 * HTTP headers.
 */

const server = createServer(async (req, res) => {
  try {
    /*
     * Request URL
     *
     * Parse the incoming URL and extract its path. Query parameters are not used when resolving
     * local files.
     *
     * Requests to the root URL (/) are mapped to the playground's main HTML page.
     */

    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname =
      url.pathname === "/"
        ? "/playground/index.html"
        : decodeURIComponent(url.pathname);

    /*
     * File path resolution
     *
     * Convert the decoded URL path into an absolute file system path. Resolve relative path
     * segments before performing access checks to prevent directory traversal through encoded or
     * relative paths.
     */

    const file = resolve(root, `.${pathname}`);

    /*
     * Directory access validation
     *
     * Verify that the requested path is located inside one of the permitted resource directories.
     *
     * Return HTTP 403 (Forbidden) if the requested location is outside these directories.
     */

    const allowed = roots.find(({ path }) => contains(path, file));

    if (!allowed) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    /*
     * Symbolic link and file validation
     *
     * Resolve the actual file system location and verify that it is still inside the corresponding
     * permitted directory.
     *
     * This prevents symbolic links from being used to access files outside the allowed resource
     * directories.
     *
     * Only regular files may be served. Directory listings and other special file system entries
     * are not supported.
     */

    const actual = await realpath(file);

    if (!contains(allowed.real, actual) || !(await stat(actual)).isFile()) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    /*
     * File loading
     *
     * Read the validated file asynchronously so that file system operations do not block other
     * incoming requests.
     */

    const content = await readFile(actual);

    /*
     * HTTP response headers
     *
     * content-type: Identifies the file format and character encoding. Unknown file extensions use
     * the generic binary content type.
     *
     * x-content-type-options: Prevents the browser from guessing a different content type.
     *
     * cache-control: Prevents resource caching so that changes to the playground or compiled
     * library become visible when the page is reloaded.
     */

    res.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    });

    res.end(content);
  } catch {
    /*
     * Error handling
     *
     * Return HTTP 404 (Not Found) if the requested file does not exist, cannot be read, or the
     * request URL cannot be processed.
     *
     * Internal error details and local file system paths are not exposed to the browser.
     */

    res.writeHead(404);
    res.end("Not found");
  }
});

/*
 * Server startup
 *
 * Bind the server to the local IPv4 loopback interface (127.0.0.1) so that it is not directly
 * accessible from other computers.
 *
 * Display the actual server URL once it is ready to accept requests. Reading the assigned port from
 * the server also supports automatic port allocation when PORT is set to 0.
 */

server.listen(port, "127.0.0.1", () => {
  console.log(`Playground: http://127.0.0.1:${server.address().port}/`);
});
