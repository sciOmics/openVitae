import { describe, expect, it } from "vitest";
import type { Technique } from "../api/client";
import { childrenOf, parseOutline, parsePlanNotes, pathOf, splitLinks, youtubeId } from "./techniques";

const names = (entries: { name: string; children?: unknown[] }[]): unknown =>
  entries.map((e) => (e.children?.length ? { [e.name]: names(e.children as never) } : e.name));

describe("parseOutline", () => {
  it("reads flat notes: headings side by side, lines under the heading above", () => {
    const { entries, count } = parseOutline(`Basic Movements:
[BASIC]
Shrimp
Technical Stand Up

Side Control Top:
Americana
*Kimura to Back Take
Mount Bottom:
Knee-Elbow Escape
Knee-Elbow Escape
https://www.youtube.com/shorts/d5nPSniDbJk
`);
    expect(names(entries)).toEqual([
      { "Basic Movements": ["Shrimp", "Technical Stand Up"] },
      { "Side Control Top": ["Americana", "Kimura to Back Take"] },
      { "Mount Bottom": ["Knee-Elbow Escape"] },
    ]);
    expect(count).toBe(8);
    expect(entries[0].children![0].level).toBe("basic");
    expect(entries[1].children![0].level).toBeNull();
    expect(entries[2].children![0].links).toEqual(["https://www.youtube.com/shorts/d5nPSniDbJk"]);
  });

  it("nests by indent, and splits a description off a name", () => {
    const { entries } = parseOutline(`Standing Wrestling:
  Collar Tie:
    - Pop: both have collar ties, pop his collar tie straight up
    - Snap Down [ADVANCED]
  Single Leg:
    Defense: Head Push
Back:
  Rear Naked Choke`);
    expect(names(entries)).toEqual([
      { "Standing Wrestling": [{ "Collar Tie": ["Pop", "Snap Down"] }, { "Single Leg": ["Defense: Head Push"] }] },
      { Back: ["Rear Naked Choke"] },
    ]);
    const pop = entries[0].children![0].children![0];
    expect(pop.notes).toBe("both have collar ties, pop his collar tie straight up");
    expect(entries[0].children![0].children![1].level).toBe("advanced");
  });

  it("puts lines indented under an entry beneath it", () => {
    const { entries } = parseOutline("Knee on Belly Defense:\n  Shallow\n    Elbow to leg connection, bridge");
    expect(names(entries)).toEqual([{ "Knee on Belly Defense": [{ Shallow: ["Elbow to leg connection, bridge"] }] }]);
  });
});

describe("parsePlanNotes", () => {
  it("makes a block of each heading with a blank line after it", () => {
    const plan = parsePlanNotes(`Collar Tie:

Form:
Elbow on chest
Entries:
Shoulder Post

Snatch Single:

Side Switching Drill
*Spiral Ride Finish



https://www.youtube.com/shorts/d5nPSniDbJk

https://www.youtube.com/shorts/8AGneFRLksw`);
    expect(plan.blocks).toEqual([
      { title: "Collar Tie", notes: "Form:\nElbow on chest\nEntries:\nShoulder Post" },
      { title: "Snatch Single", notes: "Side Switching Drill\nSpiral Ride Finish" },
    ]);
    expect(plan.links).toHaveLength(2);
  });

  it("makes a block of every heading when none has a blank line after it", () => {
    const plan = parsePlanNotes("Warm up\nWarm-up:\nShrimps\nDrill:\nArm drags");
    expect(plan.blocks.map((b) => b.title)).toEqual(["Warm-up", "Drill"]);
    expect(plan.notes).toBe("Warm up");
  });
});

describe("helpers", () => {
  const t = (id: string, name: string, parent: string | null, position = 0) =>
    ({ id, name, parent_id: parent, position }) as Technique;

  it("orders children and names the path", () => {
    const all = [t("c", "Snap down", "b", 1), t("d", "Pop", "b", 0), t("b", "Collar tie", "a"), t("a", "Standing", null)];
    expect(childrenOf(all).get("b")!.map((x) => x.name)).toEqual(["Pop", "Snap down"]);
    expect(pathOf(all[0], new Map(all.map((x) => [x.id, x])))).toEqual(["Standing", "Collar tie"]);
  });

  it("finds links and YouTube ids", () => {
    expect(splitLinks("See https://youtu.be/abcdefghijk.")).toEqual([
      { text: "See " },
      { text: "https://youtu.be/abcdefghijk", url: "https://youtu.be/abcdefghijk" },
      { text: "." },
    ]);
    expect(youtubeId("https://www.youtube.com/shorts/d5nPSniDbJk")).toBe("d5nPSniDbJk");
    expect(youtubeId("https://www.youtube.com/watch?v=8AGneFRLksw&t=3")).toBe("8AGneFRLksw");
    expect(youtubeId("https://example.com")).toBeNull();
  });
});
