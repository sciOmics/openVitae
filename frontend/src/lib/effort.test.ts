import { describe, expect, it } from "vitest";
import { effortChoices, effortLabel, effortScale, effortText, effortWords, nextStep, repsLeft } from "./effort";

const dumbbell = { load: "weight", counts: "reps" } as const;
const pushUp = { load: "none", counts: "reps" } as const;
const band = { load: "level", counts: "reps" } as const;
const plank = { load: "none", counts: "time" } as const;

describe("set effort", () => {
  it("names each rating", () => {
    expect([4, 3, 2, 1, 0].map(effortLabel)).toEqual(["Easy", "3 left", "2 left", "1 left", "To failure"]);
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
      text: "To failure last time: stay at 45 lb until it feels better",
    });
  });

  it("rates on the exercise's scale, else the account's, with holds and carries by feel", () => {
    expect(effortScale({ effort: "rpe", counts: "reps" }, "rir")).toBe("rpe");
    expect(effortScale({ effort: null, counts: "reps" }, "rir")).toBe("rir");
    expect(effortScale({ effort: null, counts: "distance" }, "rir")).toBe("feel");
    expect(effortScale({ effort: null, counts: "time" }, "rpe")).toBe("rpe");
    expect(effortScale({ effort: null, counts: "reps" }, "none")).toBe("none");
    expect(effortChoices("feel").map((c) => c.label)).toEqual(["Easy", "Moderate", "Hard"]);
    expect(effortChoices("rpe").at(-1)?.label).toBe("10");
    expect(effortChoices("none")).toEqual([]);
    expect([effortText({ rpe: 8.5 }), effortText({ feel: "hard" }), effortText({})]).toEqual(["RPE 8.5", "Hard", null]);
  });

  it("weighs RPE and feel as reps left for the suggestion", () => {
    expect([repsLeft({ rpe: 10 }), repsLeft({ rpe: 6 }), repsLeft({ feel: "moderate" })]).toEqual([0, 4, 2]);
    expect(nextStep([{ rpe: 7, weight: 20 }], dumbbell, "kg", 2.5)?.kind).toBe("up");
    expect(nextStep([{ feel: "moderate", weight: 20 }], dumbbell, "kg", 2.5)?.kind).toBe("more");
    expect(nextStep([{ rpe: 7, weight: 20 }, { feel: "hard", weight: 20 }], dumbbell, "kg", 2.5)?.text).toBe(
      "Hard last time: stay at 20 kg until it feels better",
    );
  });
});
