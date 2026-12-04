/*---------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the MIT License.
 *---------------------------------------------------------*/

/**
 * Public package entry point for Graffiti date-time formatting.
 *
 * This module re-exports standalone formatting functions, the immutable formatter factory, public
 * input and option types, capability diagnostics, and the built-in translation locale identifiers.
 */
export {
  formatDate,
  formatTime,
  formatDateTime,
  formatDateRange,
  formatTimeRange,
  formatDateTimeRange,
  formatMonth,
  formatWeekday,
  formatTimeZone,
  formatUtcOffset,
  formatCalendarWeek,
  formatQuarter,
  formatAge,
} from "./date.js";
export {
  formatRelativeTime,
  formatRelativeDate,
  formatFriendlyTime,
  getNextRefreshAt,
} from "./relative.js";
export {
  formatDuration,
  formatElapsedTime,
  formatCountdown,
} from "./duration.js";
export { createDateTimeFormatter } from "./factory.js";
export type {
  InstantInput,
  DateInput,
  DateTimeInput,
  DateTimeStyle,
  DisplayStyle,
  TimeInput,
  DurationFields,
  DurationInput,
  DurationUnit,
  TemporalInstantLike,
  TemporalZonedDateTimeLike,
  TemporalPlainDateLike,
  TemporalPlainDateTimeLike,
  TemporalPlainTimeLike,
  LocaleInput,
  DateTimeTranslations,
  TranslationCatalog,
  FormatOptions,
  DateFormatOptions,
  TimeFormatOptions,
  DateTimeFormatOptions,
  RelativeTimeOptions,
  RelativeDateOptions,
  RelativeThresholds,
  RelativeUnit,
  FriendlyTimeOptions,
  DurationFormatOptions,
  ElapsedTimeOptions,
  CountdownOptions,
  TimeZoneFormatOptions,
  UtcOffsetFormatOptions,
  CalendarWeekOptions,
  QuarterFormatOptions,
  AgeFormatOptions,
  RefreshOptions,
  DateTimeFormatter,
} from "./types.js";
export type {
  RuntimeCapabilities,
  LocaleCapabilities,
} from "./capabilities.js";
export {
  getRuntimeCapabilities,
  getLocaleCapabilities,
} from "./capabilities.js";
export { supportedTranslationLocales } from "./localization/translations.js";
