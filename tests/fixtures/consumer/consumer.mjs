/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Verifies the public runtime contract of the independently installed npm package.
 *
 * The consumer imports the library through its published package name rather than
 * through source files or relative paths. This verifies package resolution, the
 * complete public export surface and representative formatting behavior.
 *
 * The fixture is shared by package verification and installed-package compatibility
 * tests to ensure consistent expectations across supported Node.js environments.
 */

import assert from "node:assert/strict";
import * as api from "@stuebersystems/graffiti-temporal-kit";

/**
 * Explicit inventory of the public runtime functions.
 *
 * Maintaining this list independently of the library implementation ensures that
 * unintentionally removed, renamed or exposed functions are detected.
 */
const functions = [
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
];

/** Complete public export surface, including non-function exports. */
const expectedExports = [...functions, "supportedTranslationLocales"].sort();

// Compare sorted export names to detect both missing and unexpected public exports
// without depending on their enumeration order.
assert.deepEqual(Object.keys(api).sort(), expectedExports);

// Verify that every expected public function is callable.
for (const name of functions) assert.equal(typeof api[name], "function", name);

// Verify that the translation locale inventory is exposed and includes English.
assert.ok(Array.isArray(api.supportedTranslationLocales) && api.supportedTranslationLocales.includes("en"));

// Exercise representative formatting operations through a configured formatter.
// Explicit locale and time-zone settings make the assertions independent of the host environment.
const formatter = api.createDateTimeFormatter({ locale: "de-DE", timeZone: "UTC" });

assert.equal(formatter.date("2026-12-03"), "3. Dezember 2026");

// Verify the default elapsed time representation and the explicit two-digit hours option.
assert.equal(formatter.elapsedTime(125_000), "2:05");
assert.equal(formatter.elapsedTime(125_000, { hours: "2-digit" }), "00:02:05");
