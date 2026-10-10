import { describe, expect, it } from "vitest";
import type { EnergyDay } from "../api/client";
import { weeklyEnergy } from "./energy";

const day = (date: string, intake: number | null, burned: number | null, weight: number | null): EnergyDay => ({
  date,
  intake,
  burned,
  weight_trend: weight,
});

describe("weeklyEnergy", () => {
  it("averages each week over the days that have numbers", () => {
    const weeks = weeklyEnergy(
      [
        day("2026-09-07", 2400, 2700, 91.5), // a Monday
        day("2026-09-08", null, 2650, null),
        day("2026-09-09", 2600, null, 91.3),
        day("2026-09-14", 2200, null, null),
        day("2026-09-21", null, null, 91.2), // one weigh-in: against the week before's
      ],
      "monday",
    );
    expect(weeks).toEqual([
      { week: "2026-09-07", intake: 2500, burned: 2675, logged: 2, weightChange: expect.closeTo(-0.2, 5) },
      { week: "2026-09-14", intake: 2200, burned: null, logged: 1, weightChange: null },
      { week: "2026-09-21", intake: null, burned: null, logged: 0, weightChange: expect.closeTo(-0.1, 5) },
    ]);
  });
});
