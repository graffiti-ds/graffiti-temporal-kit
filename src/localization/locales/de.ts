/*------------------------------------------------------------
 *  Copyright (c) STÜBER SYSTEMS GmbH. All rights reserved.
 *  Licensed under the GNU Affero General Public License v3.0.
 *------------------------------------------------------------*/

import type { DateTimeTranslations } from "../../types.js";

/** German built-in phrases used alongside native Intl date and time data. */
export default {
  today: "Heute",
  yesterday: "Gestern",
  tomorrow: "Morgen",
  justNow: "Gerade eben",
  inAMoment: "Gleich",
  calendarWeek: "KW",
  quarter: "Q",
  dateTimeSeparator: ", "
} satisfies DateTimeTranslations;
