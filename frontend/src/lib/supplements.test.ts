import { describe, expect, it } from "vitest";
import type { SupplementDay } from "../api/client";
import type { OutboxEntry } from "./outbox";
import { checklist, formatDose } from "./supplements";

describe("formatDose", () => {
  it.each([
    [5, "g", "5 g"],
    [1, "scoop", "1 scoop"],
    [2, "scoop", "2 scoops"],
    [1000, "IU", "1000 IU"],
    [0.5, "capsule", "0.5 capsules"],
    [2.333, "ml", "2.33 ml"],
    [3, "servings", "3 servings"],
  ])("%s %s -> %s", (amount, unit, expected) => {
    expect(formatDose(amount, unit)).toBe(expected);
  });
});

describe("checklist", () => {
  const supplement = (id: string) => ({ id, name: id }) as SupplementDay["items"][number]["supplement"];
  const day = {
    date: "2026-10-10",
    items: [
      { supplement: supplement("creatine"), intakes: [{ id: "saved-1" }] },
      { supplement: supplement("magnesium"), intakes: [] },
    ],
  } as SupplementDay;
  const waiting = (id: string, more: Partial<OutboxEntry>): OutboxEntry => ({
    id,
    userId: "u1",
    method: "POST",
    path: "/api/v1/supplements/intakes",
    kind: "intake",
    label: id,
    date: "2026-10-10",
    refresh: [],
    createdAt: "2026-10-10T07:00:00Z",
    ...more,
  });

  it("counts intakes waiting to be sent, and leaves out ones undone that way", () => {
    const outbox = [
      waiting("saved-1:undo", { method: "DELETE", kind: "intake-undo", ref: "saved-1" }),
      waiting("queued-1", { ref: "magnesium" }),
      waiting("other-day", { ref: "magnesium", date: "2026-10-09" }),
      waiting("refused", { ref: "magnesium", refused: "Unknown supplement" }),
    ];
    expect(checklist(day, outbox).map((row) => [row.supplement.id, row.intakeIds])).toEqual([
      ["creatine", []],
      ["magnesium", ["queued-1"]],
    ]);
  });

  it("keeps an intake ticked between sending it and the refresh, counted once", () => {
    const sentNotRefreshed = [waiting("sent-1", { ref: "magnesium", sent: true })];
    expect(checklist(day, sentNotRefreshed)[1].intakeIds).toEqual(["sent-1"]);
    // The refresh brings it from the server before the outbox lets it go.
    const refreshed = {
      ...day,
      items: [day.items[0], { ...day.items[1], intakes: [{ id: "sent-1" }] }],
    } as SupplementDay;
    expect(checklist(refreshed, sentNotRefreshed)[1].intakeIds).toEqual(["sent-1"]);
  });
});
