import { describe, expect, it } from "vitest";
import { blockTimes, matExtras, matTiles, rankLabel, withMatExtras } from "./matSession";

describe("a martial-arts session's details", () => {
  it("reads and replaces them in the extras, keeping the rest", () => {
    const extra = { rounds: 5, round_s: 300, sparring_s: "lots", device: "Watch" };
    expect(matExtras(extra)).toEqual({ rounds: 5, round_s: 300 });
    expect(withMatExtras(extra, { rounds: 6, drilling_s: 1200 })).toEqual({
      rounds: 6,
      drilling_s: 1200,
      device: "Watch",
    });
  });

  it("works out sparring and drilling from a class plan's blocks", () => {
    const blocks = [
      { block: "warmup", minutes: 10 },
      { block: "technique", minutes: 20 },
      { block: "drill", minutes: 10 },
      { block: "positional", minutes: 15 },
      { block: "rolling", minutes: 25 },
      { block: "rolling", minutes: null },
    ] as const;
    expect(blockTimes([...blocks])).toEqual({ sparring_s: 2400, drilling_s: 1800 });
    expect(blockTimes([{ block: "warmup", minutes: 10 }])).toEqual({});
  });

  it("shows them as tiles", () => {
    expect(matTiles({ rounds: 6, round_s: 300, sparring_s: 1800, drilling_s: 1500 })).toEqual([
      { label: "Rounds", value: "6 × 5:00" },
      { label: "Sparring", value: "30 min" },
      { label: "Drilling", value: "25 min" },
    ]);
    expect(matTiles({ rounds: 4 })).toEqual([{ label: "Rounds", value: "4" }]);
  });

  it("names a rank with its stripes", () => {
    expect(rankLabel("Blue belt", 2)).toBe("Blue belt · 2 stripes");
    expect(rankLabel("Blue belt", 1)).toBe("Blue belt · 1 stripe");
    expect(rankLabel("Blue belt", 0)).toBe("Blue belt");
  });
});
