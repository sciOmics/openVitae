import { describe, expect, it } from "vitest";
import { bmi, formatMetric, metricDisplay, rememberMetrics } from "./metrics";

describe("metric display", () => {
  it("shows weight in the preferred unit and converts typed values back", () => {
    const lb = metricDisplay("body_weight", "lb");
    expect(formatMetric(72.3, lb)).toBe("159.4 lb");
    expect(lb.fromDisplay(159.4)).toBeCloseTo(72.3, 2);
    expect(formatMetric(72.34, metricDisplay("body_weight", "kg"))).toBe("72.3 kg");
  });

  it("follows the body unit for waist and leaves the others alone", () => {
    expect(formatMetric(81.28, metricDisplay("waist", "lb"))).toBe("32.0 in");
    expect(formatMetric(81.3, metricDisplay("waist", "kg"))).toBe("81.3 cm");
    expect(formatMetric(21.3, metricDisplay("body_fat", "lb"))).toBe("21.3%");
    expect(formatMetric(58, metricDisplay("resting_hr", "lb"))).toBe("58 bpm");
  });

  it("computes BMI", () => {
    expect(bmi(70, 1.75)).toBeCloseTo(22.86, 2);
  });
});

describe("your own metrics", () => {
  it("show in the unit and precision they were defined with", () => {
    rememberMetrics([{ key: "my_ferritin", unit: "ng/mL", decimals: 0 }]);
    expect(formatMetric(85.4, metricDisplay("my_ferritin", "lb"))).toBe("85 ng/mL");
    expect(metricDisplay("my_unknown", "kg").unit).toBe("");
  });
});

describe("metrics from devices", () => {
  it("use the catalog's unit, and scores have none", () => {
    rememberMetrics([
      { key: "sleep_duration", unit: "h", decimals: 1 },
      { key: "sleep_score", unit: "", decimals: 0 },
    ]);
    expect(formatMetric(7.42, metricDisplay("sleep_duration", "kg"))).toBe("7.4 h");
    expect(formatMetric(81.6, metricDisplay("sleep_score", "kg"))).toBe("82");
  });
});
