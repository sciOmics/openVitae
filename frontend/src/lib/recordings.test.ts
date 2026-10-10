import { describe, expect, it } from "vitest";
import type { FileOutcome } from "../api/client";
import { outcomeNote, summarizeOutcomes } from "./recordings";

function outcome(status: FileOutcome["status"], message: string | null = null): FileOutcome {
  return { name: "x.fit", status, message, activity_id: null, date: null, type: null };
}

describe("summarizeOutcomes", () => {
  it("counts each kind of result in a fixed order", () => {
    const outcomes = [
      outcome("failed"),
      outcome("added"),
      outcome("duplicate"),
      outcome("added"),
      outcome("merged"),
    ];
    expect(summarizeOutcomes(outcomes)).toBe(
      "2 new activities, 1 added to an activity you'd logged, 1 already imported, 1 failed",
    );
  });

  it("says when nothing was found", () => {
    expect(summarizeOutcomes([])).toBe("No recordings found");
  });
});

describe("outcomeNote", () => {
  it("prefers the server's message and explains matches", () => {
    expect(outcomeNote(outcome("failed", "This isn't a FIT file"))).toBe("This isn't a FIT file");
    expect(outcomeNote(outcome("merged"))).toMatch(/activity you logged/);
    expect(outcomeNote(outcome("added"))).toBeNull();
  });
});
