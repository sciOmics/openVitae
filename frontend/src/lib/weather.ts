import { celsiusToUnit, METRES_PER_MILE, temperatureSymbol, type DistanceUnit, type TemperatureUnit } from "./units";

/** What Open-Meteo found for an activity (kept in its ``extra.weather``). */
export type Weather = {
  temperature_c?: number | null;
  feels_like_c?: number | null;
  humidity_pct?: number | null;
  precipitation_mm?: number | null;
  wind_speed_ms?: number | null;
  code?: number | null;
  unavailable?: boolean;
};

// WMO weather codes, as Open-Meteo reports them.
const CODES: [number[], string][] = [
  [[0], "Clear"],
  [[1], "Mostly clear"],
  [[2], "Partly cloudy"],
  [[3], "Overcast"],
  [[45, 48], "Fog"],
  [[51, 53, 55], "Drizzle"],
  [[56, 57], "Freezing drizzle"],
  [[61], "Light rain"],
  [[63], "Rain"],
  [[65], "Heavy rain"],
  [[66, 67], "Freezing rain"],
  [[71], "Light snow"],
  [[73], "Snow"],
  [[75], "Heavy snow"],
  [[77], "Snow grains"],
  [[80, 81, 82], "Rain showers"],
  [[85, 86], "Snow showers"],
  [[95], "Thunderstorm"],
  [[96, 99], "Thunderstorm with hail"],
];

export function describeConditions(code: number | null | undefined): string | null {
  if (code == null) return null;
  return CODES.find(([codes]) => codes.includes(code))?.[1] ?? null;
}

/** The activity's weather in a line, e.g. "Light rain · feels like 6°C · wind 11 km/h". */
export function weatherLine(
  value: unknown,
  units: { distance: DistanceUnit; temperature: TemperatureUnit },
): string | null {
  if (!value || typeof value !== "object") return null;
  const weather = value as Weather;
  if (weather.unavailable) return null;
  const parts: string[] = [];
  const conditions = describeConditions(weather.code);
  if (conditions) parts.push(conditions);
  if (weather.feels_like_c != null) {
    const feels = Math.round(celsiusToUnit(weather.feels_like_c, units.temperature));
    parts.push(`feels like ${feels}${temperatureSymbol(units.temperature)}`);
  }
  if (weather.wind_speed_ms != null) {
    const perHour = (weather.wind_speed_ms * 3600) / (units.distance === "km" ? 1000 : METRES_PER_MILE);
    parts.push(`wind ${Math.round(perHour)} ${units.distance === "km" ? "km/h" : "mph"}`);
  }
  if (weather.precipitation_mm) parts.push(`${weather.precipitation_mm} mm of rain in the hour`);
  return parts.length ? parts.join(" · ") : null;
}
