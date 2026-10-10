import { Alert, Button, Group, Modal, Select, Stack, Switch, Text, TextInput, Textarea } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import type { Race, TrainingPlan } from "../../api/client";
import { useCreatePlan, useDeletePlan, useUpdatePlan } from "../../api/planning";
import { formatDayLabel } from "../../lib/dates";

type Values = { name: string; goal_race_id: string | null; notes: string; archived: boolean };

/** Create a training plan (``plan`` null) or edit one. */
export function PlanFormModal({
  opened,
  plan,
  races,
  onClose,
  onCreated,
}: {
  opened: boolean;
  plan: TrainingPlan | null;
  races: Race[];
  onClose: () => void;
  onCreated?: (plan: TrainingPlan) => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={plan ? `Edit ${plan.name}` : "New training plan"}>
      <PlanForm
        key={plan?.id ?? "new"}
        plan={plan}
        races={races}
        onDone={onClose}
        onCreated={onCreated}
      />
    </Modal>
  );
}

function PlanForm({
  plan,
  races,
  onDone,
  onCreated,
}: {
  plan: TrainingPlan | null;
  races: Race[];
  onDone: () => void;
  onCreated?: (plan: TrainingPlan) => void;
}) {
  const create = useCreatePlan();
  const update = useUpdatePlan();
  const remove = useDeletePlan();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      name: plan?.name ?? "",
      goal_race_id: plan?.goal_race_id ?? null,
      notes: plan?.notes ?? "",
      archived: plan?.archived ?? false,
    },
    validate: { name: (value) => (value.trim() ? null : "Give it a name") },
  });
  const error = create.error ?? update.error ?? remove.error;
  // Upcoming races first, then the most recent past ones.
  const raceOptions = [...races]
    .sort((a, b) => Number(a.days_until < 0) - Number(b.days_until < 0))
    .map((r) => ({ value: r.id, label: `${r.name} · ${formatDayLabel(r.date)}` }));

  function save(values: Values) {
    const body = {
      name: values.name.trim(),
      goal_race_id: values.goal_race_id,
      notes: values.notes.trim() || null,
      archived: values.archived,
    };
    if (plan) {
      update.mutate({ id: plan.id, body }, { onSuccess: onDone });
    } else {
      create.mutate(body, {
        onSuccess: (created) => {
          onCreated?.(created);
          onDone();
        },
      });
    }
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <TextInput
          label="Name"
          placeholder="e.g. Marathon build"
          data-autofocus
          {...form.getInputProps("name")}
        />
        <Select
          label="Goal race"
          placeholder={raceOptions.length ? "None" : "Add races under Races"}
          data={raceOptions}
          clearable
          disabled={raceOptions.length === 0}
          {...form.getInputProps("goal_race_id")}
        />
        <Textarea label="Notes" autosize minRows={2} {...form.getInputProps("notes")} />
        {plan && (
          <Switch
            label="Archived"
            description="Hidden from the plan list; its workouts stay in your calendar"
            {...form.getInputProps("archived", { type: "checkbox" })}
          />
        )}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {plan &&
          (confirmDelete ? (
            <Stack gap="xs">
              <Text size="sm">
                {plan.workout_count > 0
                  ? `This also deletes its ${plan.workout_count} planned ${
                      plan.workout_count === 1 ? "workout" : "workouts"
                    }. Logged activities are kept.`
                  : "Logged activities are kept."}
              </Text>
              <Group gap="xs">
                <Button
                  color="red"
                  loading={remove.isPending}
                  onClick={() => remove.mutate(plan.id, { onSuccess: onDone })}
                >
                  Delete plan
                </Button>
                <Button variant="default" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </Group>
            </Stack>
          ) : (
            <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          ))}
      </Stack>
    </form>
  );
}
