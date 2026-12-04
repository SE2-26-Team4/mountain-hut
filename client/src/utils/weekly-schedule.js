const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** @param {string} value */
function parseDate(value) {
  return new Date(`${value}T00:00:00Z`);
}

/** @param {string} value */
export function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = parseDate(value);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/** @param {string} value @param {number} days */
export function addCalendarDays(value, days) {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** @param {string} value @param {number} months */
export function addCalendarMonths(value, months) {
  const date = parseDate(value);
  const day = date.getUTCDate();

  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);

  const monthEnd = new Date(date);
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, monthEnd.getUTCDate()));

  return date.toISOString().slice(0, 10);
}

/** @param {string} value */
export function startOfWeek(value) {
  const weekday = parseDate(value).getUTCDay();
  return addCalendarDays(value, -((weekday + 6) % 7));
}

/** @param {string} start @param {string} end */
export function formatScheduleRange(start, end) {
  return dateFormatter.formatRange(parseDate(start), parseDate(end));
}

/**
 * Returns the rounded edges of a visible seven-day calendar band.
 *
 * @param {string} day
 * @param {string} weekStart
 * @param {number} column Calendar column, Monday = 0.
 * @param {boolean} [clipAtMonth] True when adjacent-month days are hidden.
 */
export function weekBandEdges(day, weekStart, column, clipAtMonth = false) {
  const classes = [];
  const nextDay = addCalendarDays(day, 1);

  const startsVisibleMonth = clipAtMonth && day.endsWith("-01");
  const endsVisibleMonth = clipAtMonth && nextDay.endsWith("-01");

  if (day === weekStart || column === 0 || startsVisibleMonth) {
    classes.push("copy-calendar__day--left");
  }

  if (
    day === addCalendarDays(weekStart, 6) ||
    column === 6 ||
    endsVisibleMonth
  ) {
    classes.push("copy-calendar__day--right");
  }

  return classes.join(" ");
}
