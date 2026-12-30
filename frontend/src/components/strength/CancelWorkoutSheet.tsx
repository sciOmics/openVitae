import { Button, Group, Stack, Text } from "@mantine/core";
import type { WorkoutDraft } from "../../lib/workoutDraft";
import { BottomSheet } from "../BottomSheet";

/** Asks before a workout in progress (or a correction of a saved one's sets) is thrown away. */
export function CancelWorkoutSheet({
  draft,
  opened,
  onClose,
  onConfirm,
}: {
  draft: WorkoutDraft;
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const fresh = draft.mode === "new";
  const done = draft.sets.filter((set) => set.done).length;
  let message: string;
  if (!fresh) message = "The sets go back to how they were saved.";
  else if (done > 0) message = `Nothing is saved, including the ${done} ${done === 1 ? "set" : "sets"} marked done.`;
  else message = "Nothing is saved.";
  return (
    <BottomSheet
      opened={opened}
      onClose={onClose}
      title={fresh ? `Cancel ${draft.title}?` : "Discard these changes?"}
    >
      <Stack>
        <Text size="sm">{message}</Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            {fresh ? "Keep going" : "Keep editing"}
          </Button>
          <Button color="red" onClick={onConfirm}>
            {fresh ? "Cancel workout" : "Discard changes"}
          </Button>
        </Group>
      </Stack>
    </BottomSheet>
  );
}
