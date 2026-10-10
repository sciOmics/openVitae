import { Group, Text, UnstyledButton } from "@mantine/core";
import type { Food } from "../../api/client";
import { amount } from "../../lib/food";

/** A food to pick from a list: its name, serving and calories. */
export function FoodRow({ food, note, onPick }: { food: Food; note?: string; onPick: () => void }) {
  return (
    <UnstyledButton onClick={onPick} py={6} style={{ display: "block", width: "100%" }}>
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
        <Text size="sm" style={{ flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
          {amount(food.calories, "kcal")} kcal
        </Text>
      </Group>
    </UnstyledButton>
  );
}
