/**
 * Unit conversion, parsing and formatting. The API always uses SI units (seconds, metres,
 * kilograms, °C); these helpers convert to and from what the user prefers to see and type.
 */

export type DistanceUnit = "km" | "mi";
export type MassUnit = "kg" | "lb";
export type TemperatureUnit = "c" | "f";

export const KG_PER_LB = 0.45359237;
export const METRES_PER_MILE = 1609.344;

// --- Durations -------------------------------------------------------------------------------

/**
 * Parse a duration typed by a person into seconds.
 * Accepts "h:mm:ss", "mm:ss", or a plain number of minutes ("45", "48.5").
 * Returns null for empty or unreadable input.
 */
export function parseDuration(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 60);

  const parts = trimmed.split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  if (!parts.every((part, i) => (i === 0 ? /^\d+$/ : /^\d{1,2}(\.\d+)?$/).test(part))) {
    return null;
  }
  const numbers = parts.map(Number);
  // Minutes and seconds after the first field must be below 60.
  if (numbers.slice(1).some((n) => n >= 60)) return null;
  return numbers.reduce((total, n) => total * 60 + n, 0);
}

/** Format seconds as "52:17" or "4:05:30" (rounded to the second). */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Format seconds compactly for summaries: "45m", "4h 12m". */
export function formatHoursMinutes(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// --- Distance and pace -----------------------------------------------------------------------

export function metresToUnit(metres: number, unit: DistanceUnit): number {
  return unit === "km" ? metres / 1000 : metres / METRES_PER_MILE;
}

export function unitToMetres(value: number, unit: DistanceUnit): number {
  return unit === "km" ? value * 1000 : value * METRES_PER_MILE;
}

export function formatDistance(metres: number, unit: DistanceUnit, decimals = 2): string {
  return `${metresToUnit(metres, unit).toFixed(decimals)} ${unit}`;
}

/** Pace as "8:45 /km" (or /mi), from seconds per kilometre. */
export function formatPace(secondsPerKm: number, unit: DistanceUnit): string {
  const perUnit = unit === "km" ? secondsPerKm : secondsPerKm * (METRES_PER_MILE / 1000);
  return `${formatDuration(perUnit)} /${unit}`;
}

/** Speed as "28.4 km/h" or "17.6 mph", from metres per second. */
export function formatSpeed(metresPerSecond: number, unit: DistanceUnit): string {
  const perHour = (metresPerSecond * 3600) / (unit === "km" ? 1000 : METRES_PER_MILE);
  return `${perHour.toFixed(1)} ${unit === "km" ? "km/h" : "mph"}`;
}

// --- Mass --------------------------------------------------------------------------------------

export function kgToUnit(kg: number, unit: MassUnit): number {
  return unit === "kg" ? kg : kg / KG_PER_LB;
}

export function unitToKg(value: number, unit: MassUnit): number {
  return unit === "kg" ? value : value * KG_PER_LB;
}

export function formatMass(kg: number, unit: MassUnit, decimals = 1): string {
  return `${kgToUnit(kg, unit).toFixed(decimals)} ${unit}`;
}

// --- Temperature -------------------------------------------------------------------------------

export function celsiusToUnit(celsius: number, unit: TemperatureUnit): number {
  return unit === "c" ? celsius : (celsius * 9) / 5 + 32;
}

export function unitToCelsius(value: number, unit: TemperatureUnit): number {
  return unit === "c" ? value : ((value - 32) * 5) / 9;
}

export const temperatureSymbol = (unit: TemperatureUnit) => (unit === "c" ? "°C" : "°F");

// --- Rounding for display in inputs -------------------------------------------------------------

/** Round for showing a converted value in an input, without trailing float noise. */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
