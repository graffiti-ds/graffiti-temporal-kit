[![npm](https://img.shields.io/npm/v/@stuebersystems/graffiti-temporal-kit.svg)](https://www.npmjs.com/package/@stuebersystems/graffiti-temporal-kit)
![GitHub](https://img.shields.io/github/license/graffiti-ds/graffiti.temporal-kit)

# Graffiti.TemporalKit

A lightweight, framework-independent [TypeScript](https://www.typescriptlang.org/) library for localized date, time, duration and relative time formatting in browser and Node.js applications.

+ Supports modern browsers and [Node.js](https://nodejs.org/) 22, 24 and 26.
+ Builds on native ECMAScript Intl APIs.
+ Provides localized date, time, date-time and range formatting.
+ Supports relative time, calendar-relative dates and friendly timestamps.
+ Provides duration, elapsed time and countdown formatting.
+ Supports time zones, UTC offsets and daylight saving time.
+ Provides calendar week, quarter, month, weekday and age formatting.
+ Accepts JavaScript Date objects, ISO 8601 strings, Unix timestamps and native or polyfilled Temporal objects.
+ Includes 20+ built-in translation catalogs.
+ Supports additional locales through native Intl and application-provided translations.
+ Supports customizable translation labels and localized composition patterns.
+ Provides standalone formatting functions and reusable, immutable formatter configurations.
+ Supports configurable relative-time thresholds, rounding and display styles.
+ Supports alternative display calendars, numbering systems and hour cycles.
+ Provides refresh-time estimation for relative and friendly timestamps.
+ Includes runtime and locale compatibility diagnostics.
+ Uses bounded LRU caches for efficient reuse of native Intl formatters.
+ Provides localized fallbacks for unavailable native Intl formatting APIs.
+ Has no runtime dependencies and requires no global polyfills.
+ Ships tree-shakable ESM (ECMAScript Modules) and TypeScript declarations.

## Installation

``` sh
npm install @stuebersystems/graffiti-temporal-kit
```

## Getting started

See [GitHub wiki](https://github.com/graffiti-ds/graffiti.temporal-kit/wiki).

## Development and Testing

### Prerequisites

+ [Node.js](https://nodejs.org/) 22.22.2+, 24.15.0+ or 26+ (within the supported release families).
+ npm 12 or later.

Install the locked development dependencies and Playwright browser binaries:

``` sh
npm ci --include=dev
npx playwright install
```

On Linux, use `npx playwright install --with-deps` to install the required system dependencies as well. Repeat the browser installation when Playwright is updated.

### Development commands

Command | Description
------- | -----------
`npm run build` | Compile the library into `dist/`.
`npm run typecheck` | Check TypeScript types without generating files.
`npm run build:playground` | Build the library and assemble the static playground.
`npm run playground` | Build and serve the playground locally.
`npm test` | Build and run library unit and integration tests.
`npm test -- --coverage` | Run library tests and generate a coverage report.
`npm run test:browser` | Build the playground and test it in Chromium, Firefox and WebKit.
`npm run check` | Build, run library and release tests, and verify the npm archive.
`npm run check -- --coverage` | Run the same quality gate with coverage enabled.
`npm run clean` | Remove generated output and reports.

The browser suite is separate from the local quality gate. To run it for one browser or interactively:

``` sh
npm run test:browser -- --project=chromium
npm run test:browser -- --ui
```

Open the HTML browser test report with:

``` sh
npx playwright show-report artifacts/reports/browser/html
```

Library integration tests exercise the Temporal polyfill and native Temporal when available. Native cases are skipped when the runtime does not provide Temporal.

### Advanced verification and release preparation

Use `npm run test:compiled` to test an existing library build, optionally with `-- --coverage`. Use `npm run test:release` for isolated release infrastructure tests, and `npm run test:package` to pack and verify an existing build.

To prepare both verified publication artifacts and test the exact outputs without rebuilding:

``` sh
npm run release:prepare -- --coverage
npm run test:installed
npx playwright test
```

The installed-package test checks the npm archive in an independent offline consumer. The direct Playwright invocation tests the assembled playground without rebuilding it. Avoid running `npm run test:browser` after release preparation when you want to retain these exact artifacts: a new build invalidates both publishable outputs.

GitHub Actions publishes stable versions with npm trusted publishing and deploys the verified playground. Azure Pipelines publishes uniquely versioned development packages to Azure Artifacts. The `publish:public` and `publish:internal` commands are reserved for these CI workflows.

Generated output:

Directory | Description
--------- | -----------
`dist/` | Compiled JavaScript and TypeScript declarations.
`artifacts/npm/` | Verified npm archive and release manifest.
`artifacts/playground/` | Static playground deployment.
`artifacts/reports/` | Test and coverage reports.

## Can I help?

Yes, that would be much appreciated. The best way to help is to post a response via the Issue Tracker and/or submit a Pull Request.
