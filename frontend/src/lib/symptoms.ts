import type { Symptom } from "../api/client";

export const SYMPTOM_KINDS: { value: Symptom["kind"]; label: string }[] = [
  { value: "pain", label: "Pain" },
  { value: "injury", label: "Injury" },
  { value: "illness", label: "Illness" },
  { value: "fatigue", label: "Fatigue" },
  { value: "other", label: "Other" },
];

export const BODY_AREAS = [
  "Neck",
  "Shoulder",
  "Elbow",
  "Wrist",
  "Upper back",
  "Lower back",
  "Hip",
  "Groin",
  "Hamstring",
  "Quad",
  "Knee",
  "Shin",
  "Calf",
  "Achilles",
  "Ankle",
  "Foot",
];

/** "Knee pain", "Illness", "Ankle injury". */
export function symptomName(symptom: Pick<Symptom, "kind" | "body_area">): string {
  const kind = SYMPTOM_KINDS.find((k) => k.value === symptom.kind)?.label ?? symptom.kind;
  return symptom.body_area ? `${symptom.body_area} ${kind.toLowerCase()}` : kind;
}

/** "Day 5", or "4 days" once it's over. */
export function symptomSpan(symptom: Pick<Symptom, "ongoing" | "days">): string {
  if (symptom.ongoing) return `Day ${symptom.days}`;
  return `${symptom.days} ${symptom.days === 1 ? "day" : "days"}`;
}
