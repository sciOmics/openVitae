import { describe, expect, it } from "vitest";
import { effortLabel, effortWords, nextStep } from "./effort";

const dumbbell = { load: "weight", counts: "reps" } as const;
const pushUp = { load: "none", counts: "reps" } as const;
const band = { load: "level", counts: "reps" } as const;
const plank = { load: "none", counts: "time" } as const;

describe("set effort", () => {
  it("names each rating", () => {
    expect([4, 3, 2, 1, 0].map(effortLabel)).toEqual(["Easy", "3 left", "2 left", "1 left", "Failure"]);
    expect(effortWords(1)).toBe("1 rep left");
    expect(effortWords(4)).toBe("easy, 4 or more reps left");
  });

  it("suggests nothing without a rating from last time", () => {
    expect(nextStep([{ rir: null, weight: 20 }], dumbbell, "kg", 2.5)).toBeNull();
    expect(nextStep([], dumbbell, "kg", 2.5)).toBeNull();
  });

  it("goes up a step when every rated set had 3 or more reps left", () => {
    const last = [
      { rir: 4, weight: 20 },
      { rir: 3, weight: 20 },
      { rir: null, weight: 20 },
    ];
    expect(nextStep(last, dumbbell, "kg", 2.5)).toEqual({
      kind: "up",
      text: "Easy last time: try 22.5 kg",
      weight: 22.5,
    });
    expect(nextStep([{ rir: 4, weight: null }], pushUp, "kg", 2.5)?.text).toBe("Easy last time: try 2 more reps");
    expect(nextStep([{ rir: 3, weight: null }], band, "kg", 2.5)?.text).toBe("Easy last time: try a harder level");
    expect(nextStep([{ rir: 4, weight: null }], plank, "kg", 2.5)?.text).toBe(
      "Easy last time: try holding a little longer",
    );
  });

  it("keeps the weight and adds a rep when a set was close, and stays after failure", () => {
    const close = [
      { rir: 3, weight: 45 },
      { rir: 1, weight: 45 },
    ];
    expect(nextStep(close, dumbbell, "lb", 5)).toEqual({
      kind: "more",
      text: "Close to your limit last time: keep 45 lb, aim for a rep more",
    });
    const failed = [
      { rir: 2, weight: 45 },
      { rir: 0, weight: 45 },
    ];
    expect(nextStep(failed, dumbbell, "lb", 5)).toEqual({
      kind: "hold",
      text: "Failure last time: stay at 45 lb until it feels better",
    });
  });
});
