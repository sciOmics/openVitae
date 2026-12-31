/** The time zone the tests' browser runs in, and calendar dates in it. */

/**
 * Far from UTC, so a mix-up between local and UTC dates shows for half of every day. The test
 * accounts use it too, so the browser and the server agree on what "today" is.
 */
export const TIME_ZONE = "Pacific/Auckland";

/** A date in TIME_ZONE as "YYYY-MM-DD": today, or ``days`` from today (negative for the past). */
export function localDate(days = 0, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  const date = new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** How the app names a day in labels, e.g. "Fri, Oct 9", with the year when it isn't this
 * one, e.g. "Wed, Dec 30, 2026" (the tests' browser is en-US). */
export function dayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: iso.slice(0, 4) === localDate(0).slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  });
}

/** The weekday of a date counted from Monday (0) to Sunday (6), as the app numbers them. */
export function weekdayIndex(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** A weekday's full name, e.g. "Friday". */
export function weekdayName(index: number): string {
  return new Date(Date.UTC(2024, 0, 1 + index)).toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
}
