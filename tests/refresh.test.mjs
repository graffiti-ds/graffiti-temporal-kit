/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests refresh-time estimation for relative and friendly timestamps.
 *
 * Refresh-time estimation allows applications to schedule updates when a formatted timestamp may
 * need to change, rather than repeatedly formatting values at fixed intervals.
 *
 * Coverage includes:
 *
 * - Automatic relative-time unit transitions.
 * - Exact rounding boundaries for past and future targets.
 * - Near-now expression transitions.
 * - Local midnight and daylight saving time transitions.
 * - Time zones with fractional-hour UTC offsets.
 * - Custom relative-time thresholds.
 * - JavaScript Date timestamp limits.
 * - Conservative refresh hints when the visible label remains unchanged.
 *
 * All tests use explicit reference instants to ensure deterministic behavior independently of the
 * current time.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatRelativeTime, getNextRefreshAt } from "../dist/index.js";

const REFERENCE_INSTANT = "2026-12-03T10:00:00+01:00";

const RELATIVE_OPTIONS = {
  now: REFERENCE_INSTANT,
  locale: "en-GB",
  timeZone: "Europe/Berlin",
};

const MAX_INSPECTION_MILLISECONDS = 1_500;

const UTC_OPTIONS = {
  locale: "en-GB",
  timeZone: "UTC",
};

test("Relative refresh identifies the next visible label change", () => {
  const now = new Date(REFERENCE_INSTANT).valueOf();
  const target = "2026-12-03T09:55:00+01:00";

  const next = getNextRefreshAt(target, RELATIVE_OPTIONS);

  assert.ok(next instanceof Date && next.getTime() > now);

  assert.equal(
    formatRelativeTime(target, {
      ...RELATIVE_OPTIONS,
      now: next.getTime() - 1,
    }),
    formatRelativeTime(target, RELATIVE_OPTIONS),
  );

  assert.notEqual(
    formatRelativeTime(target, {
      ...RELATIVE_OPTIONS,
      now: next.getTime(),
    }),
    formatRelativeTime(target, RELATIVE_OPTIONS),
  );
});

test("Friendly refresh uses standard-time local midnight", () => {
  const friendly = getNextRefreshAt(REFERENCE_INSTANT, {
    ...RELATIVE_OPTIONS,
    kind: "friendly",
  });

  assert.equal(friendly?.toISOString(), "2026-12-03T23:00:00.000Z");
});

test("Friendly refresh follows midnight after spring DST", () => {
  const spring = getNextRefreshAt("2026-03-29T12:00:00Z", {
    ...RELATIVE_OPTIONS,
    now: "2026-03-29T12:00:00Z",
    kind: "friendly",
  });

  assert.equal(spring?.toISOString(), "2026-03-29T22:00:00.000Z");
});

test("Friendly refresh follows midnight after autumn DST", () => {
  const autumn = getNextRefreshAt("2026-10-25T12:00:00Z", {
    ...RELATIVE_OPTIONS,
    now: "2026-10-25T12:00:00Z",
    kind: "friendly",
  });

  assert.equal(autumn?.toISOString(), "2026-10-25T23:00:00.000Z");
});

test("Long near-now windows and future-to-past boundaries", () => {
  const config = {
    ...UTC_OPTIONS,
    numeric: "auto",
    justNowThreshold: 120,
    now: 0,
  };

  assert.equal(getNextRefreshAt(0, config)?.getTime(), 120_000);

  assert.equal(getNextRefreshAt(10_000, config)?.getTime(), 10_000);

  assert.equal(
    getNextRefreshAt(0, {
      ...config,
      now: 119_999,
    })?.getTime(),
    120_000,
  );
});

test("Refresh hints preserve labels within a bounded inspection interval across rounding policies", () => {
  for (const rounding of ["round", "floor", "ceil", "trunc"]) {
    for (const target of [-45_000, -1_234, 0, 1_234, 45_000]) {
      const config = {
        ...UTC_OPTIONS,
        now: 0,
        rounding,
      };

      const refresh = getNextRefreshAt(target, config);

      assert.ok(refresh, `${rounding}, target=${target}`);

      const next = refresh.getTime();

      assert.ok(next > 0, `${rounding}, target=${target}, next=${next}`);

      const initial = formatRelativeTime(target, config);

      for (
        let now = 1;
        now < Math.min(next, MAX_INSPECTION_MILLISECONDS);
        now++
      ) {
        assert.equal(
          formatRelativeTime(target, {
            ...config,
            now,
          }),
          initial,
          `${rounding}, target=${target}, now=${now}`,
        );
      }
    }
  }
});

// Independent expected transition widths, not imported from the implementation.
const MILLISECONDS_PER_MINUTE = 60_000;
const MILLISECONDS_PER_HOUR = 3_600_000;
const MILLISECONDS_PER_DAY = 86_400_000;
const AVERAGE_GREGORIAN_YEAR_DAYS = 365.2425;
const MAX_DATE_TIMESTAMP = 8_640_000_000_000_000;
const MIN_DATE_TIMESTAMP = -MAX_DATE_TIMESTAMP;

for (const [transition, distance] of [
  ["seconds to minutes", 45_000],
  ["minutes to hours", 45 * MILLISECONDS_PER_MINUTE],
  ["hours to days", 22 * MILLISECONDS_PER_HOUR],
  ["days to weeks", 7 * MILLISECONDS_PER_DAY],
  ["weeks to months", 28 * MILLISECONDS_PER_DAY],
  ["months to years", AVERAGE_GREGORIAN_YEAR_DAYS * MILLISECONDS_PER_DAY],
]) {
  for (const direction of [-1, 1]) {
    test(`Refresh crosses ${transition}: ${direction < 0 ? "past" : "future"}`, () => {
      const target = direction * distance;
      const now = direction < 0 ? -1 : 0;

      const config = {
        ...UTC_OPTIONS,
        now,
      };

      assert.equal(getNextRefreshAt(target, config)?.getTime(), now + 1);

      assert.notEqual(
        formatRelativeTime(target, config),
        formatRelativeTime(target, {
          ...config,
          now: now + 1,
        }),
      );
    });
  }
}

for (const [rounding, past, future] of [
  ["round", 30_000, 30_001],
  ["floor", 60_000, 1],
  ["ceil", 1, 60_000],
  ["trunc", 60_000, 1],
]) {
  for (const [target, expected] of [
    [-120_000, past],
    [120_000, future],
  ]) {
    test(`Refresh at exact minute boundary: ${rounding}, target ${target}`, () => {
      const config = {
        ...UTC_OPTIONS,
        now: 0,
        unit: "minute",
        rounding,
      };

      const initial = formatRelativeTime(target, config);

      assert.equal(getNextRefreshAt(target, config)?.getTime(), expected);

      assert.equal(
        formatRelativeTime(target, {
          ...config,
          now: expected - 1,
        }),
        initial,
      );

      assert.notEqual(
        formatRelativeTime(target, {
          ...config,
          now: expected,
        }),
        initial,
      );
    });
  }
}

for (const [timeZone, expected] of [
  ["Asia/Kolkata", "2026-12-03T18:30:00.000Z"],
  ["Asia/Kathmandu", "2026-12-03T18:15:00.000Z"],
]) {
  test(`Friendly refresh follows local midnight in ${timeZone}`, () => {
    const now = "2026-12-03T12:00:00Z";

    assert.equal(
      getNextRefreshAt(now, {
        now,
        timeZone,
        kind: "friendly",
      })?.toISOString(),
      expected,
    );
  });
}

test("Refresh returns null at the maximum supported timestamp", () => {
  const now = MAX_DATE_TIMESTAMP;

  assert.equal(getNextRefreshAt(now, { now }), null);
});

test("Refresh respects a custom automatic threshold", () => {
  const config = {
    ...UTC_OPTIONS,
    now: 0,
    thresholds: {
      seconds: 40,
    },
  };

  assert.equal(getNextRefreshAt(-39_999, config)?.getTime(), 1);
  assert.equal(formatRelativeTime(-39_999, config), "40 seconds ago");
  assert.equal(
    formatRelativeTime(-39_999, { ...config, now: 1 }),
    "1 minute ago",
  );
});

test("Future near-now labels begin immediately inside the threshold", () => {
  const config = {
    ...UTC_OPTIONS,
    now: 0,
    numeric: "auto",
    justNowThreshold: 5,
  };

  const target = 5_000;

  assert.equal(getNextRefreshAt(target, config)?.getTime(), 1);

  assert.equal(
    formatRelativeTime(target, {
      ...config,
      now: 1,
    }),
    "In a moment",
  );
});

test("A hidden near-now transition may still return a conservative refresh hint", () => {
  const config = {
    ...UTC_OPTIONS,
    now: 0,
    numeric: "auto",
    justNowThreshold: 5,
    translations: {
      en: {
        justNow: "Now",
        inAMoment: "Now",
      },
    },
  };

  const target = 1_000;

  assert.equal(getNextRefreshAt(target, config)?.getTime(), target);

  assert.equal(
    formatRelativeTime(target, config),
    formatRelativeTime(target, {
      ...config,
      now: target,
    }),
  );
});

for (const [now, hours] of [
  ["2026-03-29T00:00:00+01:00", 23],
  ["2026-10-25T00:00:00+02:00", 25],
]) {
  test(`Friendly refresh spans a ${hours}-hour local day`, () =>
    assert.equal(
      getNextRefreshAt(now, {
        ...RELATIVE_OPTIONS,
        now,
        kind: "friendly",
      })?.getTime(),
      Date.parse(now) + hours * MILLISECONDS_PER_HOUR,
    ));
}
test("Refresh near the Date range endpoints remains representable", () => {
  assert.equal(
    getNextRefreshAt(MAX_DATE_TIMESTAMP, {
      ...UTC_OPTIONS,
      now: MAX_DATE_TIMESTAMP - 1,
    })?.getTime(),
    MAX_DATE_TIMESTAMP,
  );
  const next = getNextRefreshAt(MIN_DATE_TIMESTAMP, {
    ...UTC_OPTIONS,
    now: MIN_DATE_TIMESTAMP,
  });
  assert.ok(next instanceof Date && next.getTime() > MIN_DATE_TIMESTAMP);
});

test("Past near-now label expires at its exact threshold", () => {
  const config = {
    ...UTC_OPTIONS,
    now: 4_999,
    numeric: "auto",
    justNowThreshold: 5,
  };
  assert.equal(getNextRefreshAt(0, config)?.getTime(), 5_000);
  assert.equal(formatRelativeTime(0, config), "Just now");
  assert.equal(
    formatRelativeTime(0, { ...config, now: 5_000 }),
    "5 seconds ago",
  );
});

test("Relative refresh crosses zero with near-now disabled", () => {
  const config = { ...UTC_OPTIONS, now: 0, unit: "second", rounding: "ceil" };
  assert.equal(getNextRefreshAt(1, config)?.getTime(), 1);
  assert.equal(formatRelativeTime(1, { ...config, now: 1 }), "in 0 seconds");
});

for (const [options, error] of [
  [{ rounding: "invalid" }, RangeError],
  [{ thresholds: { seconds: -1 } }, RangeError],
  [{ justNowThreshold: NaN }, RangeError],
  [{ now: NaN }, RangeError],
  [{ kind: "friendly", timeZone: "Invalid/Zone" }, RangeError],
  [{ kind: "friendly", weekdayWindowDays: 99 }, RangeError],
]) {
  test(`Refresh rejects invalid configuration ${JSON.stringify(options)}`, () =>
    assert.throws(
      () => getNextRefreshAt(0, { ...UTC_OPTIONS, now: 0, ...options }),
      error,
    ));
}

for (const [now, expected] of [
  [MAX_DATE_TIMESTAMP, null],
  [MAX_DATE_TIMESTAMP - 1, MAX_DATE_TIMESTAMP],
  [MIN_DATE_TIMESTAMP, MIN_DATE_TIMESTAMP + MILLISECONDS_PER_DAY],
]) {
  test(`Friendly refresh at Date boundary ${now}`, () => {
    const result = getNextRefreshAt(now, {
      ...UTC_OPTIONS,
      now,
      kind: "friendly",
    });
    assert.equal(result?.getTime() ?? null, expected);
  });
}
