import {
  Alert,
  Button,
  Card,
  Center,
  Container,
  Divider,
  Group,
  Loader,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconPlus, IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import type { Exercise } from "../api/client";
import { useExercises } from "../api/strength";
import { ExerciseFormModal } from "../components/strength/ExerciseFormModal";
import { useUnits } from "../hooks/useUnits";
import { CATEGORIES, describeShape } from "../lib/exercises";

function Section({ title, exercises }: { title: string; exercises: Exercise[] }) {
  if (exercises.length === 0) return null;
  return (
    <Card withBorder padding="sm">
      <Text fw={600} mb={4}>
        {title}
      </Text>
      {exercises.map((exercise, index) => (
        <div key={exercise.id}>
          {index > 0 && <Divider />}
          <UnstyledButton component={Link} to={`/workouts/exercises/${exercise.id}`} display="block" w="100%" py={8}>
            <Text c={exercise.archived ? "dimmed" : undefined}>{exercise.name}</Text>
            <Text size="xs" c="dimmed">
              {describeShape(exercise)}
            </Text>
          </UnstyledButton>
        </div>
      ))}
    </Card>
  );
}

export function ExercisesPage() {
  const exercises = useExercises();
  const units = useUnits();
  const [query, setQuery] = useState("");
  // Rows open an exercise's progress page, where it can be edited; this adds new ones.
  const [creating, setCreating] = useState(false);

  const needle = query.trim().toLowerCase();
  const matches = (exercises.data ?? []).filter((e) => e.name.toLowerCase().includes(needle));
  const active = matches.filter((e) => !e.archived);

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Exercises</Title>
          <Button leftSection={<IconPlus size={18} />} onClick={() => setCreating(true)}>
            New exercise
          </Button>
        </Group>
        <TextInput
          placeholder="Search"
          leftSection={<IconSearch size={16} />}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        {exercises.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {exercises.isError && <Alert color="red">{exercises.error.message}</Alert>}
        {CATEGORIES.map((category) => (
          <Section
            key={category.value}
            title={category.label}
            exercises={active.filter((e) => e.category === category.value)}
          />
        ))}
        <Section
          title="Archived"
          exercises={matches.filter((e) => e.archived)}
        />
      </Stack>
      <ExerciseFormModal
        opened={creating}
        exercise={null}
        profileUnit={units.lifting}
        onClose={() => setCreating(false)}
      />
    </Container>
  );
}
