import { describe, expect, it } from "vitest";
import { activeEntry } from "./navigation";

const ENTRIES = [["/"], ["/workouts"], ["/more", "/food", "/workouts/exercises"]];

describe("activeEntry", () => {
  it("lights Home only on the home screen", () => {
    expect(activeEntry(ENTRIES, "/")).toBe(0);
    expect(activeEntry(ENTRIES, "/elsewhere")).toBe(-1);
  });

  it("lights an entry for its sub-screens", () => {
    expect(activeEntry(ENTRIES, "/workouts")).toBe(1);
    expect(activeEntry(ENTRIES, "/workouts/new")).toBe(1);
    expect(activeEntry(ENTRIES, "/food/recipes")).toBe(2);
  });

  it("prefers the closest match", () => {
    expect(activeEntry(ENTRIES, "/workouts/exercises")).toBe(2);
  });

  it("doesn't take a longer name for a sub-screen", () => {
    expect(activeEntry([["/goal"]], "/goals")).toBe(-1);
  });
});
