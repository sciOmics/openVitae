import {
  Alert,
  Button,
  Group,
  Input,
  Modal,
  MultiSelect,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import type { Exercise, ExerciseInput } from "../../api/client";
import { useCreateExercise, useDeleteExercise, useUpdateExercise } from "../../api/strength";
import { useProfile } from "../../api/profile";
import { EFFORT_SCALES, effortScale, type EffortScale } from "../../lib/effort";
import { CATEGORIES, EQUIPMENT, MUSCLE_GROUPS } from "../../lib/exercises";
import { REST_CHOICES, restLabel } from "../../lib/rest";
import type { MassUnit } from "../../lib/units";

type Values = Omit<ExerciseInput, "default_unit" | "effort" | "rest_s"> & {
  // "profile" means: follow the lifting unit in Settings, and likewise for the rest.
  default_unit: MassUnit | "profile";
  effort: EffortScale | "profile";
  // Seconds, as a string for the select.
  rest_s: string;
};

function initial(exercise: Exercise | null, name: string): Values {
  return {
    name: exercise?.name ?? name,
    category: exercise?.category ?? "other",
    equipment: exercise?.equipment ?? "other",
    load: exercise?.load ?? "weight",
    counts: exercise?.counts ?? "reps",
    per_side: exercise?.per_side ?? false,
    implements: exercise?.implements ?? 1,
    default_unit: exercise?.default_unit ?? "profile",
    muscles: exercise?.muscles ?? [],
    secondary_muscles: exercise?.secondary_muscles ?? [],
    notes: exercise?.notes ?? "",
    archived: exercise?.archived ?? false,
    effort: exercise?.effort ?? "profile",
    rest_s: exercise?.rest_s != null ? String(exercise.rest_s) : "profile",
  };
}

/** Create an exercise (``exercise`` null) or edit one. */
export function ExerciseFormModal({
  opened,
  exercise,
  initialName = "",
  profileUnit,
  onClose,
  onSaved,
}: {
  opened: boolean;
  exercise: Exercise | null;
  initialName?: string;
  profileUnit: MassUnit;
  onClose: () => void;
  onSaved?: (exercise: Exercise) => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={exercise ? "Edit exercise" : "New exercise"}>
      <ExerciseForm
        key={exercise?.id ?? `new-${initialName}`}
        exercise={exercise}
        initialName={initialName}
        profileUnit={profileUnit}
        onDone={(saved) => {
          if (saved) onSaved?.(saved);
          onClose();
        }}
      />
    </Modal>
  );
}

function ExerciseForm({
  exercise,
  initialName,
  profileUnit,
  onDone,
}: {
  exercise: Exercise | null;
  initialName: string;
  profileUnit: MassUnit;
  onDone: (saved: Exercise | null) => void;
}) {
  const create = useCreateExercise();
  const update = useUpdateExercise();
  const remove = useDeleteExercise();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: initial(exercise, initialName),
    validate: { name: (value) => (value.trim() ? null : "Give it a name") },
  });
  const values = form.values;
  // What "my setting" means for this exercise: holds and carries aren't rated by reps left.
  const usual = useProfile().data;
  const usualScale = effortScale({ effort: null, counts: values.counts }, usual?.effort_scale ?? "rir");
  const usualEffort = EFFORT_SCALES.find((s) => s.value === usualScale)?.label.toLowerCase();
  const error = create.error ?? update.error ?? remove.error;

  function save(v: Values) {
    const body = {
      ...v,
      name: v.name.trim(),
      notes: v.notes?.trim() || null,
      default_unit: v.default_unit === "profile" ? null : v.default_unit,
      effort: v.effort === "profile" ? null : v.effort,
      rest_s: v.rest_s === "profile" ? null : Number(v.rest_s),
      implements: v.load === "weight" ? v.implements : 1,
    };
    if (exercise) update.mutate({ id: exercise.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <TextInput label="Name" data-autofocus {...form.getInputProps("name")} />
        <SimpleGrid cols={2}>
          <Select label="Category" data={CATEGORIES} allowDeselect={false} {...form.getInputProps("category")} />
          <Select label="Equipment" data={EQUIPMENT} allowDeselect={false} {...form.getInputProps("equipment")} />
        </SimpleGrid>
        <MultiSelect
          label="Main muscles"
          description="What it trains, for sets per muscle in Strength trends"
          placeholder={values.muscles.length ? undefined : "None"}
          data={MUSCLE_GROUPS}
          searchable
          {...form.getInputProps("muscles")}
          onChange={(muscles) => {
            form.setFieldValue("muscles", muscles as Values["muscles"]);
            // A muscle is main or helping, not both.
            form.setFieldValue(
              "secondary_muscles",
              values.secondary_muscles.filter((m) => !muscles.includes(m)),
            );
          }}
        />
        <MultiSelect
          label="Also works"
          description="Muscles that help: a set counts half for them"
          placeholder={values.secondary_muscles.length ? undefined : "None"}
          data={MUSCLE_GROUPS.map((g) => ({
            group: g.group,
            items: g.items.filter((m) => !values.muscles.includes(m.value as Values["muscles"][number])),
          }))}
          searchable
          {...form.getInputProps("secondary_muscles")}
        />
        <Input.Wrapper label="Each set counts">
          <SegmentedControl
            fullWidth
            data={[
              { value: "reps", label: "Reps" },
              { value: "time", label: "Time" },
              { value: "distance", label: "Distance" },
            ]}
            {...form.getInputProps("counts")}
          />
        </Input.Wrapper>
        <Input.Wrapper label="Load">
          <SegmentedControl
            fullWidth
            data={[
              { value: "weight", label: "Weight" },
              { value: "level", label: "Level or band" },
              { value: "none", label: "Bodyweight" },
            ]}
            {...form.getInputProps("load")}
          />
        </Input.Wrapper>
        {values.load === "weight" && (
          <SimpleGrid cols={2}>
            <Input.Wrapper label="Weights" description="A pair is recorded per hand">
              <SegmentedControl
                fullWidth
                data={[
                  { value: "1", label: "One" },
                  { value: "2", label: "Pair" },
                ]}
                value={String(values.implements)}
                onChange={(value) => form.setFieldValue("implements", Number(value))}
              />
            </Input.Wrapper>
            <Select
              label="Unit"
              description="For e.g. kettlebells sold in kg"
              data={[
                { value: "profile", label: `My setting (${profileUnit})` },
                { value: "kg", label: "kg" },
                { value: "lb", label: "lb" },
              ]}
              allowDeselect={false}
              {...form.getInputProps("default_unit")}
            />
          </SimpleGrid>
        )}
        <Switch
          label="One side at a time"
          description="Reps or time are counted per side, e.g. 12/side"
          {...form.getInputProps("per_side", { type: "checkbox" })}
        />
        <SimpleGrid cols={2}>
          <Select
            label="How hard each set was"
            data={[
              { value: "profile", label: `My setting (${usualEffort})` },
              ...EFFORT_SCALES.map((s) => ({ value: s.value, label: s.label })),
            ]}
            allowDeselect={false}
            {...form.getInputProps("effort")}
          />
          <Select
            label="Rest after a set"
            data={[
              { value: "profile", label: `My setting (${restLabel(usual?.rest_s ?? 90).toLowerCase()})` },
              ...REST_CHOICES.map((s) => ({ value: String(s), label: restLabel(s) })),
            ]}
            allowDeselect={false}
            {...form.getInputProps("rest_s")}
          />
        </SimpleGrid>
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        {exercise && (
          <Switch
            label="Archived"
            description="Hidden from pickers; past workouts keep it"
            {...form.getInputProps("archived", { type: "checkbox" })}
          />
        )}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {exercise &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(exercise.id, { onSuccess: () => onDone(null) })}>
                Delete it
              </Button>
              <Button variant="default" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
              <Text size="xs" c="dimmed">
                Only possible if no template or workout uses it.
              </Text>
            </Group>
          ) : (
            <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          ))}
      </Stack>
    </form>
  );
}
