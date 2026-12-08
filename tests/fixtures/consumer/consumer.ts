/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

/**
 * Verifies the public TypeScript contract of the independently installed npm package.
 *
 * The fixture checks that public functions and types can be imported through the
 * package name, that valid inputs are accepted and that return types match the
 * documented API.
 *
 * Negative type assertions ensure that invalid inputs, unsupported options and
 * obsolete API properties are rejected by the TypeScript compiler.
 *
 * This fixture is compiled using both NodeNext and Bundler module resolution.
 * It is intended for compile-time verification only and must not be executed.
 */

import {
  createDateTimeFormatter,
  formatDate,
  formatDuration,
  getRuntimeCapabilities
} from "@stuebersystems/graffiti-temporal-kit";
import type {
  DateInput,
  DateTimeFormatter,
  DurationInput,
  ElapsedTimeOptions,
  RuntimeCapabilities
} from "@stuebersystems/graffiti-temporal-kit";

// Verify that the factory returns the publicly declared formatter interface.
const formatter: DateTimeFormatter = createDateTimeFormatter({ locale: "de-DE", timeZone: "UTC" });

// Verify that structured calendar dates, duration fields and elapsed time options
// conform to the exported input types.
const date: DateInput = { year: 2026, month: 12, day: 3 };
const duration: DurationInput = { minutes: 2, seconds: 5 };
const options: ElapsedTimeOptions = { hours: "numeric" };

// Verify that both configured formatter methods and standalone formatting functions
// return strings and accept the corresponding public input types.
const result: string = formatter.date(date);
const elapsed: string = formatter.elapsedTime(125_000, options);
const standalone: string = formatDate(date);
const formattedDuration: string = formatDuration(duration);

// Verify that runtime capability detection exposes the declared result type.
const capabilities: RuntimeCapabilities = getRuntimeCapabilities();

// Negative type assertions protect the public API against unintended changes.
// TypeScript reports an error if an @ts-expect-error directive becomes unnecessary,
// ensuring that invalid inputs and previously removed options remain rejected.

// @ts-expect-error Unsupported hours policy.
formatter.elapsedTime(125_000, { hours: "always" });

// @ts-expect-error Removed option.
formatter.elapsedTime(125_000, { padHours: true });

// @ts-expect-error Date input requires a complete calendar date.
formatDate({ year: 2026, month: 12 });

// @ts-expect-error Duration fields must be numeric.
formatDuration({ seconds: "5" });

// @ts-expect-error Formatting returns a string, not a number.
const wrongResult: number = formatter.date(date);
