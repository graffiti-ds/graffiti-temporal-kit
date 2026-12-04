/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Tests built-in translation catalogs, locale negotiation and localized composition of date and
 * time expressions.
 *
 * Coverage includes:
 *
 * - Built-in phrase translations for all supported catalog locales.
 * - Integration of translated labels with native Intl formatting.
 * - Language, script and regional locale resolution.
 * - Application-provided translation overrides.
 * - Fallback behavior for locales without built-in translations.
 * - Norwegian locale aliases and Chinese script selection.
 * - Completeness and registration of translation catalogs.
 * - Custom composition patterns for friendly timestamps, calendar weeks and quarters.
 * - Explicit numbering systems in right-to-left locales.
 *
 * Expected translated phrases are defined independently of the production catalogs. Native
 * formatting results are derived from Intl where appropriate to accommodate runtime-specific
 * differences.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatCalendarWeek,
  formatQuarter,
  createDateTimeFormatter,
  formatFriendlyTime,
  formatRelativeDate,
  formatRelativeTime,
  supportedTranslationLocales,
} from "../dist/index.js";

const BERLIN_REFERENCE_INSTANT = "2026-12-03T10:00:00+01:00";

const RELATIVE_OPTIONS = {
  now: BERLIN_REFERENCE_INSTANT,
  locale: "en-GB",
  timeZone: "Europe/Berlin",
};

const UTC_REFERENCE_INSTANT = "2026-12-03T10:00:00Z";

const EXPECTED_LOCALE_TRANSLATIONS = [
  {
    locale: "en-GB",
    yesterday: "Yesterday",
    justNow: "Just now",
    dateTimeSeparator: ", ",
    today: "Today",
    tomorrow: "Tomorrow",
    inAMoment: "In a moment",
    calendarWeek: "W",
    quarter: "Q",
  },
  {
    locale: "de-DE",
    yesterday: "Gestern",
    justNow: "Gerade eben",
    dateTimeSeparator: ", ",
    today: "Heute",
    tomorrow: "Morgen",
    inAMoment: "Gleich",
    calendarWeek: "KW",
    quarter: "Q",
  },
  {
    locale: "fr-FR",
    yesterday: "Hier",
    justNow: "À l’instant",
    dateTimeSeparator: ", ",
    today: "Aujourd’hui",
    tomorrow: "Demain",
    inAMoment: "Dans un instant",
    calendarWeek: "S",
    quarter: "T",
  },
  {
    locale: "it-IT",
    yesterday: "Ieri",
    justNow: "Proprio ora",
    dateTimeSeparator: ", ",
    today: "Oggi",
    tomorrow: "Domani",
    inAMoment: "Tra un attimo",
    calendarWeek: "Sett. ",
    quarter: "T",
  },
  {
    locale: "tr-TR",
    yesterday: "Dün",
    justNow: "Az önce",
    dateTimeSeparator: ", ",
    today: "Bugün",
    tomorrow: "Yarın",
    inAMoment: "Birazdan",
    calendarWeek: "Hafta ",
    quarter: "Ç",
  },
  {
    locale: "es-ES",
    yesterday: "Ayer",
    justNow: "Ahora mismo",
    dateTimeSeparator: ", ",
    today: "Hoy",
    tomorrow: "Mañana",
    inAMoment: "En un momento",
    calendarWeek: "Sem. ",
    quarter: "T",
  },
  {
    locale: "pt-PT",
    yesterday: "Ontem",
    justNow: "Agora mesmo",
    dateTimeSeparator: ", ",
    today: "Hoje",
    tomorrow: "Amanhã",
    inAMoment: "Daqui a instantes",
    calendarWeek: "Sem. ",
    quarter: "T",
  },
  {
    locale: "nl-NL",
    yesterday: "Gisteren",
    justNow: "Zojuist",
    dateTimeSeparator: ", ",
    today: "Vandaag",
    tomorrow: "Morgen",
    inAMoment: "Zo meteen",
    calendarWeek: "Week ",
    quarter: "K",
  },
  {
    locale: "sv-SE",
    yesterday: "Igår",
    justNow: "Nyss",
    dateTimeSeparator: ", ",
    today: "Idag",
    tomorrow: "Imorgon",
    inAMoment: "Strax",
    calendarWeek: "V. ",
    quarter: "K",
  },
  {
    locale: "fi-FI",
    yesterday: "Eilen",
    justNow: "Juuri nyt",
    dateTimeSeparator: ", ",
    today: "Tänään",
    tomorrow: "Huomenna",
    inAMoment: "Hetken kuluttua",
    calendarWeek: "Viikko ",
    quarter: "Q",
  },
  {
    locale: "da-DK",
    yesterday: "I går",
    justNow: "Lige nu",
    dateTimeSeparator: ", ",
    today: "I dag",
    tomorrow: "I morgen",
    inAMoment: "Om et øjeblik",
    calendarWeek: "Uge ",
    quarter: "K",
  },
  {
    locale: "nb-NO",
    yesterday: "I går",
    justNow: "Akkurat nå",
    dateTimeSeparator: ", ",
    today: "I dag",
    tomorrow: "I morgen",
    inAMoment: "Om et øyeblikk",
    calendarWeek: "Uke ",
    quarter: "K",
  },
  {
    locale: "pl-PL",
    yesterday: "Wczoraj",
    justNow: "Przed chwilą",
    dateTimeSeparator: ", ",
    today: "Dzisiaj",
    tomorrow: "Jutro",
    inAMoment: "Za chwilę",
    calendarWeek: "Tydz. ",
    quarter: "Kw. ",
  },
  {
    locale: "cs-CZ",
    yesterday: "Včera",
    justNow: "Právě teď",
    dateTimeSeparator: ", ",
    today: "Dnes",
    tomorrow: "Zítra",
    inAMoment: "Za okamžik",
    calendarWeek: "Týden ",
    quarter: "Q",
  },
  {
    locale: "ar-EG",
    yesterday: "أمس",
    justNow: "الآن",
    dateTimeSeparator: "، ",
    today: "اليوم",
    tomorrow: "غدًا",
    inAMoment: "بعد لحظات",
    calendarWeek: "الأسبوع ",
    quarter: "الربع ",
  },
  {
    locale: "zh-CN",
    yesterday: "昨天",
    justNow: "刚刚",
    dateTimeSeparator: "，",
    today: "今天",
    tomorrow: "明天",
    inAMoment: "片刻后",
    calendarWeek: "周次 ",
    quarter: "季度 ",
  },
  {
    locale: "zh-TW",
    yesterday: "昨天",
    justNow: "剛剛",
    dateTimeSeparator: "，",
    today: "今天",
    tomorrow: "明天",
    inAMoment: "片刻後",
    calendarWeek: "週次 ",
    quarter: "季度 ",
  },
  {
    locale: "ja-JP",
    yesterday: "昨日",
    justNow: "たった今",
    dateTimeSeparator: " ",
    today: "今日",
    tomorrow: "明日",
    inAMoment: "まもなく",
    calendarWeek: "週番号 ",
    quarter: "四半期 ",
  },
  {
    locale: "hi-IN",
    yesterday: "बीता कल",
    justNow: "अभी-अभी",
    dateTimeSeparator: ", ",
    today: "आज",
    tomorrow: "आने वाला कल",
    inAMoment: "कुछ ही क्षणों में",
    calendarWeek: "सप्ताह ",
    quarter: "तिमाही ",
  },
  {
    locale: "ru-RU",
    yesterday: "Вчера",
    justNow: "Только что",
    dateTimeSeparator: ", ",
    today: "Сегодня",
    tomorrow: "Завтра",
    inAMoment: "Через мгновение",
    calendarWeek: "Неделя ",
    quarter: "Кв. ",
  },
  {
    locale: "uk-UA",
    yesterday: "Вчора",
    justNow: "Щойно",
    dateTimeSeparator: ", ",
    today: "Сьогодні",
    tomorrow: "Завтра",
    inAMoment: "За мить",
    calendarWeek: "Тиждень ",
    quarter: "Кв. ",
  },
];

for (const {
  locale,
  yesterday,
  justNow,
  today,
  tomorrow,
  inAMoment,
  calendarWeek,
  quarter,
  dateTimeSeparator: separator,
} of EXPECTED_LOCALE_TRANSLATIONS) {
  test(`Catalog and native localization: ${locale}`, () => {
    const formatOptions = {
      locale,
      now: UTC_REFERENCE_INSTANT,
      timeZone: "UTC",
    };

    assert.equal(formatRelativeDate("2026-12-02", formatOptions), yesterday);
    assert.equal(formatRelativeDate("2026-12-03", formatOptions), today);
    assert.equal(formatRelativeDate("2026-12-04", formatOptions), tomorrow);
    assert.equal(
      formatRelativeTime(Date.parse(UTC_REFERENCE_INSTANT) + 1_000, {
        ...formatOptions,
        numeric: "auto",
        justNowThreshold: 10,
      }),
      inAMoment,
    );
    const numberFormatter = new Intl.NumberFormat(locale, {
      useGrouping: false,
    });
    assert.equal(
      formatCalendarWeek("2026-12-03", formatOptions),
      `${calendarWeek}${numberFormatter.format(49)} ${numberFormatter.format(2026)}`,
    );
    assert.equal(
      formatQuarter("2026-12-03", formatOptions),
      `${quarter}${numberFormatter.format(4)} ${numberFormatter.format(2026)}`,
    );

    assert.equal(
      formatFriendlyTime("2026-12-02T14:30:00Z", formatOptions),
      `${yesterday}${separator}${new Intl.DateTimeFormat(locale, {
        timeZone: "UTC",
        hourCycle: "h23",
        timeStyle: "short",
      }).format(new Date("2026-12-02T14:30:00Z"))}`,
    );

    assert.equal(
      formatRelativeTime(UTC_REFERENCE_INSTANT, {
        ...formatOptions,
        numeric: "auto",
        justNowThreshold: 10,
      }),
      justNow,
    );

    assert.equal(
      formatRelativeTime("2026-12-03T09:55:00Z", formatOptions),
      new Intl.RelativeTimeFormat(locale).format(-5, "minute"),
    );
  });
}

test("Language and regional translation overrides apply independently", () => {
  assert.equal(
    formatRelativeDate("2026-12-02", {
      ...RELATIVE_OPTIONS,
      locale: "en-GB",
      translations: {
        en: {
          yesterday: "Prior day",
        },
      },
    }),
    "Prior day",
  );

  assert.equal(
    formatFriendlyTime("2026-12-02T14:30:00+01:00", {
      ...RELATIVE_OPTIONS,
      translations: {
        "en-GB": {
          dateTimeSeparator: " · ",
        },
      },
    }),
    "Yesterday · 14:30",
  );
});

test("Portuguese regional translation overrides do not leak across locales", () => {
  const options = {
    timeZone: "UTC",
    now: 0,
    numeric: "auto",
    justNowThreshold: 5,
    translations: {
      "pt-PT": {
        justNow: "Portugal",
      },
      "pt-BR": {
        justNow: "Brasil",
      },
    },
  };

  assert.equal(
    formatRelativeTime(0, {
      ...options,
      locale: "pt-PT",
    }),
    "Portugal",
  );

  assert.equal(
    formatRelativeTime(0, {
      ...options,
      locale: "pt-BR",
    }),
    "Brasil",
  );
});

test("Locale resolution, overrides, and unsupported catalog fallback", () => {
  const formatter = createDateTimeFormatter({
    locale: ["zz-ZZ", "de-DE"],
    translations: {
      de: {
        yesterday: "Vorheriger Tag",
      },
      "de-de": {
        justNow: "Soeben",
      },
    },
  });

  assert.equal(
    formatter.relativeDate("2026-12-02", {
      now: UTC_REFERENCE_INSTANT,
      timeZone: "UTC",
    }),
    "Vorheriger Tag",
  );

  assert.equal(
    formatter.relative(UTC_REFERENCE_INSTANT, {
      now: UTC_REFERENCE_INSTANT,
      timeZone: "UTC",
      numeric: "auto",
      justNowThreshold: 5,
    }),
    "Soeben",
  );

  assert.equal(
    formatter.relativeDate("2026-12-02", {
      now: UTC_REFERENCE_INSTANT,
      timeZone: "UTC",
      translations: {
        de: {
          yesterday: "Gestern",
        },
      },
    }),
    "Gestern",
  );

  assert.equal(
    formatRelativeTime(UTC_REFERENCE_INSTANT, {
      locale: "ko-KR",
      now: UTC_REFERENCE_INSTANT,
      timeZone: "UTC",
      numeric: "auto",
      justNowThreshold: 5,
    }),
    new Intl.RelativeTimeFormat("ko-KR", { numeric: "auto" }).format(
      -0,
      "second",
    ),
  );
});

test("Norwegian Bokmål catalogs are available for both nb-NO and no-NO", () => {
  for (const locale of ["nb-NO", "no-NO"]) {
    assert.equal(
      formatRelativeDate("2026-12-02", {
        locale,
        now: UTC_REFERENCE_INSTANT,
        timeZone: "UTC",
      }),
      "I går",
      locale,
    );
  }
});

test("Dutch language override applies to a regional locale", () => {
  assert.equal(
    formatRelativeDate("2026-12-02", {
      locale: "nl-NL",
      now: UTC_REFERENCE_INSTANT,
      timeZone: "UTC",
      translations: {
        nl: {
          yesterday: "Vorige dag",
        },
      },
    }),
    "Vorige dag",
  );
});

test("Chinese catalogs follow script and region, with script-specific overrides", () => {
  for (const locale of ["zh", "zh-CN", "zh-SG", "zh-Hans", "zh-Hans-TW"]) {
    assert.equal(
      formatRelativeTime(UTC_REFERENCE_INSTANT, {
        locale,
        now: UTC_REFERENCE_INSTANT,
        timeZone: "UTC",
        numeric: "auto",
        justNowThreshold: 5,
      }),
      "刚刚",
      locale,
    );
  }

  for (const locale of ["zh-TW", "zh-HK", "zh-MO", "zh-Hant", "zh-Hant-CN"]) {
    assert.equal(
      formatRelativeTime(UTC_REFERENCE_INSTANT, {
        locale,
        now: UTC_REFERENCE_INSTANT,
        timeZone: "UTC",
        numeric: "auto",
        justNowThreshold: 5,
      }),
      "剛剛",
      locale,
    );
  }

  assert.equal(
    formatRelativeDate("2026-12-02", {
      locale: "zh-TW",
      now: UTC_REFERENCE_INSTANT,
      timeZone: "UTC",
      translations: {
        "zh-Hant": {
          yesterday: "昨日",
        },
      },
    }),
    "昨日",
  );

  assert.equal(
    formatRelativeDate("2026-12-02", {
      locale: "zh-TW",
      now: UTC_REFERENCE_INSTANT,
      timeZone: "UTC",
      translations: {
        "zh-Hant": {
          yesterday: "昨日",
        },
        "zh-TW": {
          yesterday: "前一日",
        },
      },
    }),
    "前一日",
  );
});

test("All expected catalogs provide every required phrase", async () => {
  const EXPECTED_CATALOG_LOCALES = [
    "ar",
    "cs",
    "da",
    "de",
    "en",
    "es",
    "fi",
    "fr",
    "hi",
    "it",
    "ja",
    "nb",
    "nl",
    "pl",
    "pt-PT",
    "ru",
    "sv",
    "tr",
    "uk",
    "zh-Hans",
    "zh-Hant",
  ];

  assert.deepEqual(
    [...supportedTranslationLocales].sort(),
    [...EXPECTED_CATALOG_LOCALES].sort(),
  );

  for (const locale of EXPECTED_CATALOG_LOCALES) {
    const { default: catalog } = await import(
      `../dist/localization/locales/${locale}.js`
    );

    for (const key of [
      "justNow",
      "inAMoment",
      "today",
      "yesterday",
      "tomorrow",
      "dateTimeSeparator",
      "calendarWeek",
      "quarter",
    ]) {
      assert.ok(
        typeof catalog[key] === "string" &&
          (key === "dateTimeSeparator"
            ? catalog[key].length
            : catalog[key].trim().length),
        `${locale}: ${key}`,
      );
    }
  }
});

test("Custom composition patterns apply to friendly dates", () => {
  assert.equal(
    formatFriendlyTime("2026-12-02T14:30:00Z", {
      locale: "en-GB",
      timeZone: "UTC",
      now: UTC_REFERENCE_INSTANT,
      translations: {
        en: {
          dateTimePattern: "{date} at {time}",
        },
      },
    }),
    "Yesterday at 14:30",
  );
});

test("Explicit numbering systems are respected in right-to-left locales", () => {
  const options = {
    locale: "ar-EG",
    numberingSystem: "latn",
    now: 60_000,
  };

  assert.equal(
    formatRelativeTime(0, options),
    new Intl.RelativeTimeFormat(options.locale, {
      numberingSystem: "latn",
    }).format(-1, "minute"),
  );
});

test("Calendar week and quarter composition patterns can change field order", () => {
  const options = {
    locale: "en-GB",
    translations: {
      en: {
        calendarWeekPattern: "{year}, week {week}",
        quarterPattern: "{year}, quarter {quarter}",
      },
    },
  };

  assert.equal(formatCalendarWeek("2026-12-03", options), "2026, week 49");

  assert.equal(formatQuarter("2026-12-03", options), "2026, quarter 4");
});

test("Composition patterns override separators and can reorder or repeat fields", () => {
  const options = {
    ...RELATIVE_OPTIONS,
    translations: {
      en: {
        dateTimeSeparator: " · ",
        dateTimePattern: "{time} — {date} ({time})",
      },
    },
  };
  assert.equal(
    formatFriendlyTime("2026-12-02T14:30:00+01:00", options),
    "14:30 — Yesterday (14:30)",
  );
});

test("Custom catalog extends a language without built-in phrases", () => {
  const options = {
    locale: "ko-KR",
    timeZone: "UTC",
    now: UTC_REFERENCE_INSTANT,
    translations: { ko: { yesterday: "Custom prior" } },
  };
  assert.equal(formatRelativeDate("2026-12-02", options), "Custom prior");
});

test("Unicode numbering extension preserves the underlying phrase catalog", () => {
  const locale = "ar-EG-u-nu-latn";
  assert.equal(
    formatRelativeDate("2026-12-02", {
      locale,
      timeZone: "UTC",
      now: UTC_REFERENCE_INSTANT,
    }),
    "أمس",
  );
  assert.equal(
    formatRelativeTime(0, { locale, now: 60_000 }),
    new Intl.RelativeTimeFormat(locale).format(-1, "minute"),
  );
});
