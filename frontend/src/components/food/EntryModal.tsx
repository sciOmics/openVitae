import { Alert, Button, Group, Modal, NumberInput, Select, Stack, Text } from "@mantine/core";
import { useState } from "react";
import type { FoodEntry } from "../../api/client";
import { useDeleteEntry, useUpdateEntry } from "../../api/food";
import { amount, MEALS, type Meal } from "../../lib/food";

/** Change how much of something was eaten, or the meal, or take it out. */
export function EntryModal({ entry, onClose }: { entry: FoodEntry | null; onClose: () => void }) {
  return (
    <Modal opened={entry !== null} onClose={onClose} title={entry?.name ?? ""}>
      {entry && <EntryForm key={entry.id} entry={entry} onDone={onClose} />}
    </Modal>
  );
}

function EntryForm({ entry, onDone }: { entry: FoodEntry; onDone: () => void }) {
  const update = useUpdateEntry();
  const remove = useDeleteEntry();
  const [servings, setServings] = useState<number | string>(entry.servings);
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const count = Number(servings) || 0;
  const error = update.error ?? remove.error;
  return (
    <Stack>
      {error && <Alert color="red">{error.message}</Alert>}
      <Text size="sm" c="dimmed">
        {amount(entry.calories, "kcal")} kcal
        {entry.protein_g != null && ` · ${amount(entry.protein_g, "g")} g protein`}
        {entry.carbs_g != null && ` · ${amount(entry.carbs_g, "g")} g carbs`}
        {entry.fat_g != null && ` · ${amount(entry.fat_g, "g")} g fat`}
      </Text>
      <NumberInput
        label="Servings"
        description="The numbers follow"
        min={0.25}
        max={100}
        step={0.25}
        decimalScale={2}
        value={servings}
        onChange={setServings}
      />
      <Select
        label="Meal"
        data={MEALS.map((m) => ({ value: m.value, label: m.label }))}
        value={meal}
        allowDeselect={false}
        onChange={(value) => value && setMeal(value as Meal)}
      />
      <Group>
        <Button
          loading={update.isPending}
          disabled={count <= 0}
          onClick={() =>
            update.mutate(
              {
                id: entry.id,
                body: {
                  ...(count !== entry.servings ? { servings: count } : {}),
                  ...(meal !== entry.meal ? { meal } : {}),
                },
              },
              { onSuccess: onDone },
            )
          }
        >
          Save
        </Button>
        <Button variant="subtle" color="red" loading={remove.isPending} onClick={() => remove.mutate(entry.id, { onSuccess: onDone })}>
          Remove
        </Button>
      </Group>
    </Stack>
  );
}
