import { describe, expect, it } from "vitest";
import { nudgedEnd } from "./rest";

describe("nudging a rest", () => {
  const now = 1_000_000;

  it("takes off or adds 15 seconds while it runs", () => {
    expect(nudgedEnd(now + 60_000, -15, now)).toBe(now + 45_000);
    expect(nudgedEnd(now + 60_000, 15, now)).toBe(now + 75_000);
  });

  it("never makes a rest longer with less", () => {
    // 10 seconds left: 15 less ends it now, not in 15 seconds.
    expect(nudgedEnd(now + 10_000, -15, now)).toBe(now);
    // Already over: it stays over.
    expect(nudgedEnd(now - 2_000, -15, now)).toBe(now);
  });

  it("adds from now once a rest is over", () => {
    expect(nudgedEnd(now - 2_000, 15, now)).toBe(now + 15_000);
  });
});
