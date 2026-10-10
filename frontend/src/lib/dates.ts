/**
 * Calendar dates as "YYYY-MM-DD" strings, the API's date format. Arithmetic is done in UTC so
 * the viewer's time zone and daylight-saving changes can't shift a date by a day.
 */

export type WeekStart = "monday" | "sunday";

const DAY_MS = 86_400_000;

function toUtc(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Today's date on this device. */
export function todayIso(now: Date = new Date()): string {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/** The current local time as "HH:MM". */
export function nowTime(now: Date = new Date()): string {
  return now.toTimeString().slice(0, 5);
}

export function addDays(iso: string, days: number): string {
  return toIso(new Date(toUtc(iso).getTime() + days * DAY_MS));
}

/** The first day of the week containing ``iso``. */
export function weekStartOf(iso: string, weekStart: WeekStart): string {
  const day = toUtc(iso).getUTCDay(); // 0 = Sunday
  const offset = weekStart === "monday" ? (day + 6) % 7 : day;
  return addDays(iso, -offset);
}

/** "Sun, Oct 4", or with the year when it isn't this year: "Sun, Oct 4, 2025". */
export function formatDayLabel(iso: string, today: string = todayIso()): string {
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return toUtc(iso).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
    timeZone: "UTC",
  });
}

/** "This week", "Last week", "Next week", or "Week of Sep 21". */
export function formatWeekLabel(weekIso: string, weekStart: WeekStart, today = todayIso()): string {
  const thisWeek = weekStartOf(today, weekStart);
  if (weekIso === thisWeek) return "This week";
  if (weekIso === addDays(thisWeek, -7)) return "Last week";
  if (weekIso === addDays(thisWeek, 7)) return "Next week";
  const sameYear = weekIso.slice(0, 4) === today.slice(0, 4);
  const label = toUtc(weekIso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
    timeZone: "UTC",
  });
  return `Week of ${label}`;
}

/** "Oct 5 – 11", or "Sep 28 – Oct 4" when the week spans two months. */
export function formatWeekRange(weekIso: string): string {
  const end = addDays(weekIso, 6);
  const month = (iso: string) => toUtc(iso).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });
  const day = (iso: string) => String(Number(iso.slice(8)));
  const first = `${month(weekIso)} ${day(weekIso)}`;
  return weekIso.slice(5, 7) === end.slice(5, 7)
    ? `${first} – ${day(end)}`
    : `${first} – ${month(end)} ${day(end)}`;
}

/** "Mon": the short weekday name. */
export function formatWeekday(iso: string): string {
  return toUtc(iso).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });
}

/** The days of the week starting on ``weekIso``. */
export function weekDays(weekIso: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekIso, i));
}

/** The weekday of ``iso`` counted from Monday: 0 = Monday … 6 = Sunday. */
export function weekdayIndex(iso: string): number {
  return (toUtc(iso).getUTCDay() + 6) % 7;
}

/** The name of a weekday counted from Monday (0 = Monday), e.g. "Tuesday" or "Tue". */
export function weekdayName(index: number, style: "long" | "short" = "long"): string {
  // 2024-01-01 was a Monday.
  return toUtc(addDays("2024-01-01", index)).toLocaleDateString(undefined, {
    weekday: style,
    timeZone: "UTC",
  });
}

/** "Oct 4": a moment's date, short, for chart axes (where a bare day number is ambiguous). */
export function formatShortDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** How long ago a moment was: "just now", "5 min ago", "3 h ago", or its date after a day. */
export function formatAgo(instant: string, now: Date = new Date()): string {
  const then = new Date(instant);
  const minutes = Math.round((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return then.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** How long from one day to another, roughly: "today", "9 days", "3 weeks", "7 months",
 * "1 year 3 months". */
export function formatSpan(fromIso: string, toIso: string = todayIso()): string {
  const days = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
  if (days <= 0) return "today";
  if (days < 14) return plural(days, "day");
  if (days < 56) return plural(Math.floor(days / 7), "week");
  const [y1, m1, d1] = fromIso.split("-").map(Number);
  const [y2, m2, d2] = toIso.split("-").map(Number);
  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  if (months < 12) return plural(months, "month");
  const years = Math.floor(months / 12);
  return months % 12 ? `${plural(years, "year")} ${plural(months % 12, "month")}` : plural(years, "year");
}
