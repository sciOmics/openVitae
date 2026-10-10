import { describe, expect, it } from "vitest";
import { describeDecoupling } from "./running";

describe("describeDecoupling", () => {
  it("says what the drift means", () => {
    expect(describeDecoupling(3.2)).toEqual({ text: "3.2%: pace held at the same effort", tone: "good" });
    expect(describeDecoupling(7)).toMatchObject({ tone: "neutral" });
    expect(describeDecoupling(13).tone).toBe("warning");
  });
});
