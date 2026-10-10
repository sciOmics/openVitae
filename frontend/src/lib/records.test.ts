import { describe, expect, it } from "vitest";
import { rankLabel } from "./records";

describe("rankLabel", () => {
  it("names places", () => {
    expect(rankLabel(1)).toBe("Your best");
    expect(rankLabel(2)).toBe("2nd best");
    expect(rankLabel(3)).toBe("3rd best");
    expect(rankLabel(11)).toBe("11th best");
    expect(rankLabel(22)).toBe("22nd best");
    expect(rankLabel(null)).toBeNull();
  });
});
