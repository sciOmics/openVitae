/** Labels for exercise categories and equipment, in display order. */

export const CATEGORIES = [
  { value: "push", label: "Push" },
  { value: "pull", label: "Pull" },
  { value: "legs", label: "Legs" },
  { value: "core", label: "Core" },
  { value: "mobility", label: "Mobility" },
  { value: "rehab", label: "Rehab" },
  { value: "cardio", label: "Cardio" },
  { value: "other", label: "Other" },
];

export const EQUIPMENT = [
  { value: "barbell", label: "Barbell" },
  { value: "dumbbell", label: "Dumbbell" },
  { value: "kettlebell", label: "Kettlebell" },
  { value: "cable", label: "Cable machine" },
  { value: "machine", label: "Machine" },
  { value: "band", label: "Band" },
  { value: "bodyweight", label: "Bodyweight" },
  { value: "other", label: "Other" },
];

/** Muscles an exercise can train, grouped for pickers, in display order. */
export const MUSCLE_GROUPS = [
  {
    group: "Upper body",
    items: [
      { value: "chest", label: "Chest" },
      { value: "front_delts", label: "Front delts" },
      { value: "side_delts", label: "Side delts" },
      { value: "rear_delts", label: "Rear delts" },
      { value: "triceps", label: "Triceps" },
      { value: "biceps", label: "Biceps" },
      { value: "forearms", label: "Forearms" },
      { value: "lats", label: "Lats" },
      { value: "upper_back", label: "Upper back" },
      { value: "traps", label: "Traps" },
    ],
  },
  {
    group: "Core",
    items: [
      { value: "abs", label: "Abs" },
      { value: "obliques", label: "Obliques" },
      { value: "lower_back", label: "Lower back" },
    ],
  },
  {
    group: "Lower body",
    items: [
      { value: "glutes", label: "Glutes" },
      { value: "hip_abductors", label: "Hip abductors" },
      { value: "adductors", label: "Adductors" },
      { value: "quads", label: "Quads" },
      { value: "hamstrings", label: "Hamstrings" },
      { value: "calves", label: "Calves" },
      { value: "shins", label: "Shins" },
      { value: "ankles_feet", label: "Ankles and feet" },
    ],
  },
];

const MUSCLE_LABELS = new Map(MUSCLE_GROUPS.flatMap((g) => g.items).map((m) => [m.value, m.label]));

export const muscleLabel = (muscle: string) => MUSCLE_LABELS.get(muscle) ?? muscle;

const CATEGORY_LABELS = new Map(CATEGORIES.map((c) => [c.value, c.label]));

export const categoryLabel = (category: string) => CATEGORY_LABELS.get(category) ?? category;

/** How an exercise's sets are recorded, in words: "Reps × pair of weights, per side". */
export function describeShape(exercise: {
  counts: string;
  load: string;
  implements: number;
  per_side: boolean;
}): string {
  const count = { reps: "Reps", time: "Time", distance: "Distance" }[exercise.counts] ?? "Reps";
  const load =
    exercise.load === "weight"
      ? exercise.implements > 1
        ? " × pair of weights"
        : " × weight"
      : exercise.load === "level"
        ? " × level or band"
        : "";
  return `${count}${load}${exercise.per_side ? ", per side" : ""}`;
}
