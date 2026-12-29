import { Alert, Button, Group, Input, Modal, SegmentedControl, Select, Stack, Switch, TextInput, Textarea } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useMemo, useState } from "react";
import { useActivityTypes } from "../../api/activities";
import type { Technique, TechniqueKind, TechniqueLevel } from "../../api/client";
import { useCreateTechnique, useDeleteTechnique, useUpdateTechnique } from "../../api/techniques";
import { martialArtsOptions } from "../../lib/activityTypes";
import { flatten, KINDS, LEVELS, readLinks, subtree } from "../../lib/techniques";

type Values = {
  name: string;
  parent_id: string | null;
  discipline: string;
  kind: TechniqueKind | null;
  level: TechniqueLevel | "none";
  notes: string;
  links: string;
  archived: boolean;
};

export type TechniqueDefaults = { parent_id?: string | null; discipline?: string };

/** Add an entry to the library (``technique`` null) or change one. */
export function TechniqueFormModal({
  opened,
  technique,
  techniques,
  defaults = {},
  onClose,
  onDeleted,
}: {
  opened: boolean;
  technique: Technique | null;
  techniques: Technique[];
  defaults?: TechniqueDefaults;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={technique ? "Edit technique" : "New technique"} size="lg">
      <TechniqueForm
        key={technique?.id ?? `new-${defaults.parent_id ?? ""}`}
        technique={technique}
        techniques={techniques}
        defaults={defaults}
        onDone={onClose}
        onDeleted={onDeleted ?? onClose}
      />
    </Modal>
  );
}

function TechniqueForm({
  technique,
  techniques,
  defaults,
  onDone,
  onDeleted,
}: {
  technique: Technique | null;
  techniques: Technique[];
  defaults: TechniqueDefaults;
  onDone: () => void;
  onDeleted: () => void;
}) {
  const types = useActivityTypes();
  const create = useCreateTechnique();
  const update = useUpdateTechnique();
  const remove = useDeleteTechnique();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const parent = techniques.find((t) => t.id === (technique?.parent_id ?? defaults.parent_id));
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      name: technique?.name ?? "",
      parent_id: technique?.parent_id ?? defaults.parent_id ?? null,
      discipline: technique?.discipline ?? parent?.discipline ?? defaults.discipline ?? "bjj",
      kind: technique?.kind ?? null,
      level: technique?.level ?? "none",
      notes: technique?.notes ?? "",
      links: (technique?.links ?? []).join("\n"),
      archived: technique?.archived ?? false,
    },
    validate: { name: (value) => (value.trim() ? null : "Give it a name") },
  });
  // Anywhere but under itself.
  const parentOptions = useMemo(() => {
    const excluded = technique ? subtree(technique.id, techniques) : new Set<string>();
    return flatten(techniques.filter((t) => !t.archived || t.id === form.values.parent_id))
      .filter(({ technique: t }) => !excluded.has(t.id))
      .map(({ technique: t, depth }) => ({ value: t.id, label: `${"  ".repeat(depth)}${t.name}` }));
  }, [technique, techniques, form.values.parent_id]);
  const error = create.error ?? update.error ?? remove.error;

  function save(values: Values) {
    const body = {
      name: values.name.trim(),
      parent_id: values.parent_id,
      discipline: values.discipline,
      kind: values.kind,
      level: values.level === "none" ? null : values.level,
      notes: values.notes.trim() || null,
      links: readLinks(values.links),
      archived: values.archived,
    };
    if (technique) update.mutate({ id: technique.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <TextInput label="Name" placeholder="e.g. Scissor sweep" data-autofocus {...form.getInputProps("name")} />
        <Select
          label="Under"
          description="A position, or a technique this is a variation of"
          placeholder="The top of the library"
          data={parentOptions}
          searchable
          clearable
          styles={{ option: { whiteSpace: "pre" } }}
          {...form.getInputProps("parent_id")}
        />
        <Group grow align="flex-start">
          <Select label="Kind" placeholder="Any" data={KINDS} clearable {...form.getInputProps("kind")} />
          <Select
            label="Discipline"
            data={martialArtsOptions(types.data ?? [], form.values.discipline)}
            allowDeselect={false}
            {...form.getInputProps("discipline")}
          />
        </Group>
        <Input.Wrapper label="Level">
          <SegmentedControl
            fullWidth
            data={[{ value: "none", label: "None" }, ...LEVELS.map(({ value, label }) => ({ value, label }))]}
            {...form.getInputProps("level")}
          />
        </Input.Wrapper>
        <Textarea
          label="Notes"
          placeholder="Key points, grips, common mistakes…"
          autosize
          minRows={3}
          {...form.getInputProps("notes")}
        />
        <Textarea
          label="Links"
          description="Videos or pages about it, one to a line"
          placeholder="https://www.youtube.com/…"
          autosize
          minRows={1}
          {...form.getInputProps("links")}
        />
        {technique && (
          <Switch
            label="Archived"
            description="Hidden from the library and pickers; sessions keep it"
            {...form.getInputProps("archived", { type: "checkbox" })}
          />
        )}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {technique &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(technique.id, { onSuccess: onDeleted })}>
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
