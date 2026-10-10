import type { FileOutcome } from "../api/client";

export type OutcomeStatus = FileOutcome["status"];

const ORDER: OutcomeStatus[] = ["added", "merged", "duplicate", "skipped", "failed"];

export const OUTCOME_BADGES: Record<OutcomeStatus, { label: string; color: string }> = {
  added: { label: "New", color: "teal" },
  merged: { label: "Matched", color: "blue" },
  duplicate: { label: "Already here", color: "gray" },
  skipped: { label: "Skipped", color: "gray" },
  failed: { label: "Failed", color: "red" },
};

const PHRASES: Record<OutcomeStatus, (n: number) => string> = {
  added: (n) => `${n} new ${n === 1 ? "activity" : "activities"}`,
  merged: (n) => `${n} added to ${n === 1 ? "an activity" : "activities"} you'd logged`,
  duplicate: (n) => `${n} already imported`,
  skipped: (n) => `${n} skipped`,
  failed: (n) => `${n} failed`,
};

/** One line about an import, e.g. "2 new activities, 1 already imported". */
export function summarizeOutcomes(outcomes: FileOutcome[]): string {
  const counts = new Map<OutcomeStatus, number>();
  for (const outcome of outcomes) counts.set(outcome.status, (counts.get(outcome.status) ?? 0) + 1);
  const parts = ORDER.filter((status) => counts.has(status)).map((status) =>
    PHRASES[status](counts.get(status)!),
  );
  return parts.length > 0 ? parts.join(", ") : "No recordings found";
}

/** The explanation shown under a file: the server's message, or what "matched" means. */
export function outcomeNote(outcome: FileOutcome): string | null {
  if (outcome.message) return outcome.message;
  if (outcome.status === "merged") return "Its measurements were added to the activity you logged";
  return null;
}
