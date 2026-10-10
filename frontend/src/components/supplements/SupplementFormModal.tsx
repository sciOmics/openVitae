import {
  Alert,
  Autocomplete,
  Button,
  Group,
  Input,
  Modal,
  NumberInput,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Switch,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import type { Supplement } from "../../api/client";
import {
  useCreateSupplement,
  useDeleteSupplement,
  useUpdateSupplement,
} from "../../api/supplements";
import { COMMON_UNITS, SCHEDULES } from "../../lib/supplements";

type Values = {
  name: string;
  dose: number | string;
  unit: string;
  schedule: "daily" | "training_days" | "as_needed";
  protein_g: number | string;
  calories: number | string;
  notes: string;
  archived: boolean;
};

const optional = (value: number | string) => (value === "" ? null : Number(value));

/** Add a supplement (``supplement`` null) or edit one. */
export function SupplementFormModal({
  opened,
  supplement,
  onClose,
}: {
  opened: boolean;
  supplement: Supplement | null;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={supplement ? `Edit ${supplement.name}` : "Add supplement"}>
      <SupplementForm key={supplement?.id ?? "new"} supplement={supplement} onDone={onClose} />
    </Modal>
  );
}

function SupplementForm({ supplement, onDone }: { supplement: Supplement | null; onDone: () => void }) {
  const create = useCreateSupplement();
  const update = useUpdateSupplement();
  const remove = useDeleteSupplement();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      name: supplement?.name ?? "",
      dose: supplement?.dose ?? "",
      unit: supplement?.unit ?? "g",
      schedule: supplement?.schedule ?? "daily",
      protein_g: supplement?.protein_g ?? "",
      calories: supplement?.calories ?? "",
      notes: supplement?.notes ?? "",
      archived: supplement?.archived ?? false,
    },
    validate: {
      name: (value) => (value.trim() ? null : "Give it a name"),
      dose: (value) => (value === "" || Number(value) <= 0 ? "Enter the usual amount" : null),
      unit: (value) => (value.trim() ? null : "Enter a unit"),
    },
  });
  const error = create.error ?? update.error ?? remove.error;

  function save(values: Values) {
    const body = {
      name: values.name.trim(),
      dose: Number(values.dose),
      unit: values.unit.trim(),
      schedule: values.schedule,
      protein_g: optional(values.protein_g),
      calories: optional(values.calories),
      notes: values.notes.trim() || null,
      archived: values.archived,
    };
    if (supplement) update.mutate({ id: supplement.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <TextInput label="Name" placeholder="e.g. Creatine" data-autofocus {...form.getInputProps("name")} />
        <SimpleGrid cols={2}>
          <NumberInput label="Usual dose" min={0} decimalScale={2} inputMode="decimal" {...form.getInputProps("dose")} />
          <Autocomplete label="Unit" data={COMMON_UNITS} {...form.getInputProps("unit")} />
        </SimpleGrid>
        <Input.Wrapper label="When">
          <SegmentedControl fullWidth data={SCHEDULES} {...form.getInputProps("schedule")} />
        </Input.Wrapper>
        <SimpleGrid cols={2}>
          <NumberInput
            label="Protein per dose (g)"
            description="Optional, e.g. for shakes"
            min={0}
            decimalScale={1}
            {...form.getInputProps("protein_g")}
          />
          <NumberInput
            label="Calories per dose"
            description="Optional"
            min={0}
            decimalScale={0}
            {...form.getInputProps("calories")}
          />
        </SimpleGrid>
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        {supplement && (
          <Switch
            label="Archived"
            description="Hidden from the daily checklist; its history is kept"
            {...form.getInputProps("archived", { type: "checkbox" })}
          />
        )}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {supplement &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(supplement.id, { onSuccess: onDone })}>
                Delete it
              </Button>
              <Button variant="default" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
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
