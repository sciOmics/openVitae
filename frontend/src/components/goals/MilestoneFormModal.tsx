import { Alert, Button, Group, Modal, NumberInput, Select, SimpleGrid, Stack, TextInput, Textarea } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import type { ActivityType, Milestone, MilestoneInput } from "../../api/client";
import { useCreateMilestone, useDeleteMilestone, useUpdateMilestone } from "../../api/goals";
import { groupedTypeOptions } from "../../lib/activityTypes";
import { todayIso } from "../../lib/dates";
import { MILESTONE_KINDS } from "../../lib/goals";

type Values = {
  date: string;
  end_date: string;
  kind: MilestoneInput["kind"];
  title: string;
  activity_type: string | null;
  stripes: number | string;
  notes: string;
};

type Preset = Partial<Pick<Values, "kind" | "activity_type">>;

/** Add a milestone (``milestone`` null), starting from ``preset`` if given, or edit one. */
export function MilestoneFormModal({
  opened,
  milestone,
  types,
  preset,
  title,
  onClose,
}: {
  opened: boolean;
  milestone: Milestone | null;
  types: ActivityType[];
  preset?: Preset;
  title?: string;
  onClose: () => void;
}) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={title ?? (milestone ? "Edit milestone" : "New milestone")}
    >
      <MilestoneForm
        key={milestone?.id ?? `new-${preset?.kind ?? ""}-${preset?.activity_type ?? ""}`}
        milestone={milestone}
        types={types}
        preset={preset}
        onDone={onClose}
      />
    </Modal>
  );
}

function MilestoneForm({
  milestone,
  types,
  preset,
  onDone,
}: {
  milestone: Milestone | null;
  types: ActivityType[];
  preset?: Preset;
  onDone: () => void;
}) {
  const create = useCreateMilestone();
  const update = useUpdateMilestone();
  const remove = useDeleteMilestone();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      date: milestone?.date ?? todayIso(),
      end_date: milestone?.end_date ?? "",
      kind: milestone?.kind ?? preset?.kind ?? "rank",
      title: milestone?.title ?? "",
      activity_type: milestone?.activity_type ?? preset?.activity_type ?? null,
      stripes: milestone?.stripes ?? "",
      notes: milestone?.notes ?? "",
    },
    validate: {
      date: (value) => (value ? null : "Pick a date"),
      title: (value) => (value.trim() ? null : "Give it a name"),
      end_date: (value, all) => (value && value < all.date ? "It can't end before it starts" : null),
    },
  });
  const error = create.error ?? update.error ?? remove.error;

  function save(v: Values) {
    const body: MilestoneInput = {
      date: v.date,
      end_date: v.end_date || null,
      kind: v.kind,
      title: v.title.trim(),
      activity_type: v.activity_type,
      stripes: v.kind === "rank" && v.stripes !== "" ? Number(v.stripes) : null,
      notes: v.notes.trim() || null,
    };
    if (milestone) update.mutate({ id: milestone.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <TextInput label="Name" placeholder="e.g. Blue belt" data-autofocus {...form.getInputProps("title")} />
        <SimpleGrid cols={2}>
          <Select label="Kind" data={MILESTONE_KINDS} allowDeselect={false} {...form.getInputProps("kind")} />
          <Select
            label="Training"
            placeholder="None"
            description="Count it since then"
            data={groupedTypeOptions(types, form.values.activity_type)}
            clearable
            {...form.getInputProps("activity_type")}
          />
        </SimpleGrid>
        <SimpleGrid cols={2}>
          <TextInput label="Date" type="date" {...form.getInputProps("date")} />
          {form.values.kind === "rank" ? (
            <NumberInput
              label="Stripes"
              description="Or degrees"
              min={0}
              max={10}
              allowDecimal={false}
              {...form.getInputProps("stripes")}
            />
          ) : (
            <TextInput label="Until" type="date" description="For a period" {...form.getInputProps("end_date")} />
          )}
        </SimpleGrid>
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {milestone &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(milestone.id, { onSuccess: onDone })}>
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
