import { describe, expect, it } from "vitest";
import { describeConditions, weatherLine } from "./weather";

describe("weather", () => {
  it("names the conditions from their code", () => {
    expect(describeConditions(0)).toBe("Clear");
    expect(describeConditions(61)).toBe("Light rain");
    expect(describeConditions(96)).toBe("Thunderstorm with hail");
    expect(describeConditions(42)).toBeNull();
    expect(describeConditions(null)).toBeNull();
  });

  it("puts what was found in one line, in your units", () => {
    const weather = { code: 61, feels_like_c: 6.4, wind_speed_ms: 3.1, precipitation_mm: 0.2 };
    expect(weatherLine(weather, { distance: "km", temperature: "c" })).toBe(
      "Light rain · feels like 6°C · wind 11 km/h · 0.2 mm of rain in the hour",
    );
    expect(weatherLine({ wind_speed_ms: 4.47, feels_like_c: 0 }, { distance: "mi", temperature: "f" })).toBe(
      "feels like 32°F · wind 10 mph",
    );
  });

  it("is empty when there's nothing to say", () => {
    expect(weatherLine(undefined, { distance: "km", temperature: "c" })).toBeNull();
    expect(weatherLine({ unavailable: true }, { distance: "km", temperature: "c" })).toBeNull();
  });
});
