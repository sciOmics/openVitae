import { describe, expect, it } from "vitest";
import type { StrengthRecord } from "../api/client";
import { categoryName, describeRecord } from "./strength";

function record(
  kind: StrengthRecord["kind"],
  value: number,
  previous: number,
  unit: string | null = null,
): StrengthRecord {
  return { exercise_id: "e", exercise: "X", date: "2026-09-28", activity_id: "a", kind, value, previous, unit };
}

describe("strength", () => {
  it("describes records in the lifting unit", () => {
    expect(describeRecord(record("heaviest", 20, 19), "kg")).toBe("Heaviest 20 kg (was 19 kg)");
    expect(describeRecord(record("e1rm", 22, 21), "lb")).toBe("Estimated 1RM 48.5 lb (was 46.3 lb)");
    expect(describeRecord(record("most_reps", 14, 12), "kg")).toBe("Most reps 14 (was 12)");
    // The unit the set was logged in wins over the profile's.
    expect(describeRecord(record("heaviest", 22, 21, "lb"), "kg")).toBe("Heaviest 48.5 lb (was 46.3 lb)");
    expect(describeRecord(record("longest_hold", 75, 60), "kg")).toBe("Longest hold 1:15 (was 1:00)");
  });

  it("names categories", () => {
    expect(categoryName("push")).toBe("Push");
    expect(categoryName("full_body")).toBe("Full body");
  });
});
