/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/** Invokes the calling npm CLI directly through Node.js, including on Windows. */
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { root } from "./project.mjs";

const exec = promisify(execFile);

function npmArgs(args) {
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error("Run this command through npm");
  return [cli, ...args];
}

/** Runs npm synchronously, with caller-specific output and timeout options. */
export function npm(args, cwd = root, options = {}) {
  return execFileSync(process.execPath, npmArgs(args), { cwd, encoding: "utf8", ...options });
}

/** Runs npm asynchronously and preserves structured subprocess errors for registry clients. */
export function npmAsync(args, cwd = root, options = {}) {
  return exec(process.execPath, npmArgs(args), { cwd, encoding: "utf8", ...options });
}
