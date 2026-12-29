import { Alert, Button, Modal, NumberInput, SimpleGrid, Stack, Text } from "@mantine/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { NutritionTargets } from "../../api/client";
import { useUpdateProfile } from "../../api/profile";

const value = (v: number | null) => v ?? "";
const number = (v: number | string) => (v === "" ? null : Number(v));

/** Daily targets for calories and macros; any can be left empty. */
export function TargetsModal({
  opened,
  targets,
  onClose,
}: {
  opened: boolean;
  targets: NutritionTargets;
  onClose: () => void;
}) {
  const update = useUpdateProfile();
  const queryClient = useQueryClient();
  const [calories, setCalories] = useState<number | string>(value(targets.calories));
  const [protein, setProtein] = useState<number | string>(value(targets.protein_g));
  const [carbs, setCarbs] = useState<number | string>(value(targets.carbs_g));
  const [fat, setFat] = useState<number | string>(value(targets.fat_g));
  return (
    <Modal opened={opened} onClose={onClose} title="Daily targets">
      <Stack>
        {update.error && <Alert color="red">{update.error.message}</Alert>}
        <Text size="sm" c="dimmed">
          What you aim for each day. Leave any empty to just see the numbers.
        </Text>
        <SimpleGrid cols={2} spacing="xs">
          <NumberInput label="Calories" suffix=" kcal" min={500} max={10000} step={50} value={calories} onChange={setCalories} />
          <NumberInput label="Protein" suffix=" g" min={1} max={1000} value={protein} onChange={setProtein} />
          <NumberInput label="Carbs" suffix=" g" min={1} max={1000} value={carbs} onChange={setCarbs} />
          <NumberInput label="Fat" suffix=" g" min={1} max={1000} value={fat} onChange={setFat} />
        </SimpleGrid>
        <Button
          loading={update.isPending}
          onClick={() =>
            update.mutate(
              {
                calorie_target: number(calories),
                protein_target_g: number(protein),
                carbs_target_g: number(carbs),
                fat_target_g: number(fat),
              },
              {
                onSuccess: () => {
                  // The day's totals show the targets.
                  void queryClient.invalidateQueries({ queryKey: ["food"] });
                  onClose();
                },
              },
            )
          }
        >
          Save targets
        </Button>
      </Stack>
    </Modal>
  );
}
