import type { ActivityType } from "../api/client";

export type Category = ActivityType["category"];

export const CATEGORY_LABELS: Record<Category, string> = {
  endurance: "Cardio",
  strength: "Strength",
  martial_arts: "Martial arts",
  mobility: "Mobility",
  other: "Other",
};

/**
 * Activity types grouped by category, in the shape Mantine's Select expects. Archived types are
 * left out, except ``keep`` (the one already chosen).
 */
export function groupedTypeOptions(types: ActivityType[], keep?: string | null) {
  const groups = new Map<Category, { value: string; label: string }[]>();
  for (const type of types.filter((t) => !t.archived || t.key === keep)) {
    const items = groups.get(type.category) ?? [];
    items.push({ value: type.key, label: type.name });
    groups.set(type.category, items);
  }
  return [...groups].map(([category, items]) => ({ group: CATEGORY_LABELS[category], items }));
}

/** Martial-arts types for a Select (BJJ first, as the default), archived ones left out except
 * ``keep``. */
export function martialArtsOptions(types: ActivityType[], keep?: string | null) {
  return types
    .filter((t) => t.category === "martial_arts" && (!t.archived || t.key === keep))
    .sort((a, b) => Number(b.key === "bjj") - Number(a.key === "bjj"))
    .map((t) => ({ value: t.key, label: t.name }));
}
