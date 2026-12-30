import { describe, expect, it } from "vitest";
import { linkUrl, tokenFromHash } from "./accountLinks";

describe("account links", () => {
  it("puts the token after a #, on the page for its kind", () => {
    const origin = "https://fitness.example";
    expect(linkUrl({ kind: "invite", token: "abc" }, origin)).toBe("https://fitness.example/join#abc");
    expect(linkUrl({ kind: "reset", token: "xyz" }, origin)).toBe("https://fitness.example/reset-password#xyz");
  });

  it("reads the token back", () => {
    expect(tokenFromHash("#abc-123")).toBe("abc-123");
    expect(tokenFromHash("")).toBe("");
  });
});
