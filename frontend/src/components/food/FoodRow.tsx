import { Group, Text, ThemeIcon, UnstyledButton } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import type { Food } from "../../api/client";
import { amount } from "../../lib/food";

/** A food to pick from a list: its name, serving and calories, ticked once it's picked. */
export function FoodRow({
  food,
  note,
  picked,
  onPick,
}: {
  food: Food;
  note?: string;
  /** Picked to add, in a list where several can be: tapping again takes it off. */
  picked?: boolean;
  onPick: () => void;
}) {
  return (
    <UnstyledButton
      onClick={onPick}
      py={6}
      aria-pressed={picked}
      style={{ display: "block", width: "100%" }}
    >
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={500} truncate>
            {food.name}
            {food.brand && (
              <Text span size="sm" c="dimmed">
                {" "}
                {food.brand}
              </Text>
            )}
          </Text>
          <Text size="xs" c="dimmed">
            {food.serving}
            {note && ` · ${note}`}
          </Text>
        </div>
        <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
          <Text size="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
            {amount(food.calories, "kcal")} kcal
          </Text>
          {picked !== undefined && (
            <ThemeIcon size={20} radius="xl" variant={picked ? "filled" : "default"} aria-hidden>
              <IconCheck size={12} style={{ opacity: picked ? 1 : 0.3 }} />
            </ThemeIcon>
          )}
        </Group>
      </Group>
    </UnstyledButton>
  );
}
