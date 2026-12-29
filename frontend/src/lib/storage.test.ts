import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_KEY, keep } from "./storage";

/** Storage that holds at most ``limit`` characters, like the browser's few megabytes. */
function smallStorage(limit: number): Storage {
  const data = new Map<string, string>();
  const used = () => [...data.values()].reduce((sum, value) => sum + value.length, 0);
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (used() - (data.get(key)?.length ?? 0) + value.length > limit) {
        throw new DOMException("full", "QuotaExceededError");
      }
      data.set(key, value);
    },
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
}

describe("keeping what matters", () => {
  beforeEach(() => vi.stubGlobal("localStorage", smallStorage(100)));
  afterEach(() => vi.unstubAllGlobals());

  it("makes room by dropping the offline copy, which can be fetched again", () => {
    localStorage.setItem(CACHE_KEY, "x".repeat(80));
    expect(keep("openvitae.workout", "y".repeat(50))).toBe(true);
    expect(localStorage.getItem("openvitae.workout")).toHaveLength(50);
    expect(localStorage.getItem(CACHE_KEY)).toBeNull();
  });

  it("says so when there's still no room", () => {
    localStorage.setItem("something else", "x".repeat(80));
    expect(keep("openvitae.workout", "y".repeat(50))).toBe(false);
    expect(localStorage.getItem("openvitae.workout")).toBeNull();
    // Once there's room again, it's kept as before.
    localStorage.removeItem("something else");
    expect(keep("openvitae.workout", "y".repeat(50))).toBe(true);
  });
});
