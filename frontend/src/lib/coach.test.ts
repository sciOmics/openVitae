import { describe, expect, it } from "vitest";
import { lookedAt, toolLabel } from "./coach";

describe("coach", () => {
  it("names what was looked up, once each", () => {
    expect(lookedAt([])).toBeNull();
    expect(lookedAt(["weekly_report"])).toBe("Looked at a weekly report");
    expect(lookedAt(["weekly_report", "training_load", "weekly_report", "recovery"])).toBe(
      "Looked at a weekly report, training load and recovery",
    );
    expect(toolLabel("some_new_tool")).toBe("some new tool");
  });
});
