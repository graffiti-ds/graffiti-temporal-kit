/**
 * Browser entry point for the interactive Graffiti date-time formatting playground.
 *
 * This module reads the playground form, creates a shared formatter from the selected
 * options, and renders each public formatting method independently. The capability
 * diagnostics help identify native Intl and Temporal support.
 */

import {
  createDateTimeFormatter,
  getRuntimeCapabilities,
  getLocaleCapabilities,
} from "../dist/index.js";

/**
 * Playground settings form.
 *
 * @type {HTMLFormElement}
 */
const form = document.getElementById("settings");

/**
 * Container for the formatted output examples.
 *
 * @type {HTMLElement}
 */
const results = document.getElementById("results");

/**
 * Status message shown for the rendered example set.
 *
 * @type {HTMLElement}
 */
const status = document.getElementById("status");

/**
 * Initial named form values used by the reset action.
 */
const initial = [...new FormData(form)].map(([key, value]) => [
  key,
  String(value),
]);

/**
 * Reads the current form values and renders all formatter examples.
 *
 * Each result is calculated and displayed independently so a failure in one
 * example does not prevent the remaining examples from rendering.
 */
function render() {
  const data = Object.fromEntries(new FormData(form));
  // Current uses the browser language preference, not the page language.
  const locale =
    data.locale === "current"
      ? navigator.language || Intl.DateTimeFormat().resolvedOptions().locale
      : data.locale;
  const options = {
    locale,
    timeZone: data.timeZone,
    hourCycle: data.hourCycle,
  };
  const dateOpts = { style: data.dateStyle };
  const now = data.now;
  const r = {
    now,
    style: data.relativeStyle,
    rounding: data.rounding,
    numeric: data.numeric,
    justNowThreshold: 10,
  };
  const durationOpts = {
    style: data.durationStyle,
    maxUnits: Number(data.maxUnits),
  };
  const f = createDateTimeFormatter(options);
  const dateStartTime = `${data.dateStart}T${data.timeStart}`;
  const dateEndTime = `${data.dateStart}T${data.timeEnd}`;

  /*
   * Each entry pairs an example label with a lazy calculation. Keeping the calculations separate
   * allows the render loop to isolate and report failures for an individual formatter method.
   */
  const definitions = [
    ["relative", () => f.relative(data.value, r)],
    ["relativeDate", () => f.relativeDate(data.value, { now })],
    ["friendly", () => f.friendly(data.value, { now })],
    ["date", () => f.date(data.value, dateOpts)],
    ["time", () => f.time(data.value)],
    ["dateTime", () => f.dateTime(data.value, { dateStyle: data.dateStyle })],
    ["dateRange", () => f.dateRange(data.dateStart, data.dateEnd, dateOpts)],
    ["timeRange", () => f.timeRange(data.timeStart, data.timeEnd)],
    [
      "dateTimeRange",
      () =>
        f.dateTimeRange(dateStartTime, dateEndTime, {
          dateStyle: data.dateStyle,
        }),
    ],
    ["duration", () => f.duration(Number(data.duration), durationOpts)],
    ["elapsedTime", () => f.elapsedTime(Number(data.duration))],
    ["countdown", () => f.countdown(data.value, { ...durationOpts, now })],
    ["month", () => f.month(data.value)],
    ["weekday", () => f.weekday(data.value)],
    ["timeZone", () => f.timeZone(undefined, { at: data.value })],
    ["utcOffset", () => f.utcOffset(undefined, { at: data.value })],
    ["calendarWeek", () => f.calendarWeek(data.dateStart)],
    ["quarter", () => f.quarter(data.dateStart)],
    ["age", () => f.age(data.birth, { now })],
    [
      "nextRefreshAt",
      () =>
        f
          .nextRefreshAt(data.value, { ...r, kind: "relative" })
          ?.toISOString() ?? "No refresh required",
    ],
  ];

  results.replaceChildren();
  let errors = 0;

  for (const [name, calculate] of definitions) {
    const item = document.createElement("div");
    item.className = "result-item";

    const left = document.createElement("div");
    const label = document.createElement("div");
    label.className = "result-label";
    label.textContent = `${name}()`;
    left.append(label);

    const output = document.createElement("div");
    output.className = "result-value";
    output.dir = "auto";

    try {
      output.textContent = calculate();
    } catch (error) {
      output.textContent =
        error instanceof Error ? error.message : String(error);
      output.classList.add("error");
      errors++;
    }

    item.append(left, output);
    results.append(item);
  }

  document.getElementById("capabilities").textContent = JSON.stringify(
    {
      runtime: getRuntimeCapabilities(),
      locale: getLocaleCapabilities(locale),
    },
    null,
    2,
  );

  status.textContent = errors
    ? `${errors} of ${definitions.length} examples could not be formatted.`
    : `${definitions.length} examples`;
}

/**
 * Renders the playground, replacing stale output if form processing fails.
 */
function update() {
  try {
    render();
  } catch (error) {
    results.replaceChildren();
    status.textContent = error instanceof Error ? error.message : String(error);
  }
}

form.addEventListener("input", update);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  update();
});

document.getElementById("update").addEventListener("click", update);

document.getElementById("reset").addEventListener("click", () => {
  for (const [key, value] of initial) {
    form.elements.namedItem(key).value = value;
  }
  update();
});

update();
document.getElementById("update").disabled = false;
document.getElementById("reset").disabled = false;
