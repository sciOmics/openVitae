import { Button, Modal, ScrollArea, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { IconPlus, IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import type { Exercise } from "../../api/client";
import { useExercises } from "../../api/strength";
import { categoryLabel } from "../../lib/exercises";
import type { MassUnit } from "../../lib/units";
import { ExerciseFormModal } from "./ExerciseFormModal";

/** Find an exercise by name, or create it on the spot. */
export function ExercisePicker({
  opened,
  profileUnit,
  onClose,
  onPick,
}: {
  opened: boolean;
  profileUnit: MassUnit;
  onClose: () => void;
  onPick: (exercise: Exercise) => void;
}) {
  const exercises = useExercises();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  const needle = query.trim().toLowerCase();
  const matches = (exercises.data ?? []).filter(
    (e) => !e.archived && (!needle || e.name.toLowerCase().includes(needle)),
  );
  const exact = matches.some((e) => e.name.toLowerCase() === needle);

  function pick(exercise: Exercise) {
    onPick(exercise);
    setQuery("");
    onClose();
  }

  return (
    <>
      <Modal opened={opened && !creating} onClose={onClose} title="Add exercise">
        <Stack gap="sm">
          <TextInput
            placeholder="Search exercises"
            leftSection={<IconSearch size={16} />}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            data-autofocus
          />
          {needle && !exact && (
            <Button
              variant="light"
              leftSection={<IconPlus size={16} />}
              justify="flex-start"
              onClick={() => setCreating(true)}
            >
              Create “{query.trim()}”
            </Button>
          )}
          <ScrollArea.Autosize mah={360}>
            <Stack gap={0}>
              {matches.map((exercise) => (
                <UnstyledButton
                  key={exercise.id}
                  onClick={() => pick(exercise)}
                  display="block"
                  py={8}
                  px={4}
                >
                  <Text>{exercise.name}</Text>
                  <Text size="xs" c="dimmed">
                    {categoryLabel(exercise.category)}
                  </Text>
                </UnstyledButton>
              ))}
              {exercises.isSuccess && matches.length === 0 && (
                <Text size="sm" c="dimmed" py="sm">
                  No exercises match.
                </Text>
              )}
            </Stack>
          </ScrollArea.Autosize>
        </Stack>
      </Modal>
      <ExerciseFormModal
        opened={creating}
        exercise={null}
        initialName={query.trim()}
        profileUnit={profileUnit}
        onClose={() => setCreating(false)}
        onSaved={pick}
      />
    </>
  );
}
