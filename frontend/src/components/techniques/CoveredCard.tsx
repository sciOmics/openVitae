import { ActionIcon, Alert, Anchor, Button, Card, Divider, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { IconEdit, IconPlus, IconTrash } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { Activity, Block, Covered, Technique } from "../../api/client";
import { useCovered, useSetCovered, useTechniques, useTechniqueSystems } from "../../api/techniques";
import { BLOCKS, blockLabel, flatten, pathOf } from "../../lib/techniques";
import { NotesText } from "./TechniqueBits";

type Row = {
  key: string;
  block: Block;
  techniqueId: string | null;
  title: string;
  notes: string;
  planItemId: string | null;
  systemStepId: string | null;
};

function rowsFrom(covered: Covered[]): Row[] {
  return covered.map((c) => ({
    key: c.id,
    block: c.block,
    techniqueId: c.technique_id,
    // A deleted technique's name stays as the title.
    title: c.technique_id ? "" : c.title,
    notes: c.notes ?? "",
    planItemId: c.plan_item_id,
    systemStepId: c.system_step_id,
  }));
}

/** What a martial-arts session covered, from the technique library or written in. */
export function CoveredCard({ activity }: { activity: Activity }) {
  const covered = useCovered(activity.id);
  const techniques = useTechniques();
  const [editing, setEditing] = useState(false);
  const list = covered.data ?? [];
  return (
    <Card withBorder padding="sm" component="section" aria-label="Techniques">
      <Group justify="space-between" mb={4}>
        <Text fw={600}>Techniques</Text>
        <Button size="xs" variant="light" leftSection={list.length ? <IconEdit size={14} /> : <IconPlus size={14} />} onClick={() => setEditing(true)}>
          {list.length ? "Edit" : "Add"}
        </Button>
      </Group>
      {covered.isSuccess && list.length === 0 && (
        <Text size="sm" c="dimmed">
          Note what you drilled, from your{" "}
          <Anchor component={Link} to="/martial-arts/techniques" inherit>
            technique library
          </Anchor>{" "}
          or written in.
        </Text>
      )}
      {list.map((c, index) => (
        <div key={c.id}>
          {index > 0 && <Divider />}
          <Stack gap={0} py={6}>
            <Group gap={6} wrap="nowrap">
              {c.technique_id ? (
                <Anchor component={Link} to={`/martial-arts/techniques/${c.technique_id}`} size="sm" truncate>
                  {c.title}
                </Anchor>
              ) : (
                <Text size="sm" truncate>
                  {c.title}
                </Text>
              )}
              {c.block !== "technique" && (
                <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                  {blockLabel(c.block)}
                </Text>
              )}
            </Group>
            {c.notes && <NotesText text={c.notes} size="xs" c="dimmed" />}
          </Stack>
        </div>
      ))}
      <Modal opened={editing} onClose={() => setEditing(false)} title="What it covered" size="lg">
        {editing && covered.data && techniques.data && (
          <CoveredForm activityId={activity.id} covered={covered.data} techniques={techniques.data} onDone={() => setEditing(false)} />
        )}
      </Modal>
    </Card>
  );
}

function CoveredForm({
  activityId,
  covered,
  techniques,
  onDone,
}: {
  activityId: string;
  covered: Covered[];
  techniques: Technique[];
  onDone: () => void;
}) {
  const save = useSetCovered();
  const systems = (useTechniqueSystems().data ?? []).filter((s) => !s.archived && s.steps.length > 0);
  const [rows, setRows] = useState<Row[]>(() => rowsFrom(covered));
  const [problem, setProblem] = useState<string | null>(null);
  const byId = useMemo(() => new Map(techniques.map((t) => [t.id, t])), [techniques]);
  const options = useMemo(
    () =>
      flatten(techniques.filter((t) => !t.archived || rows.some((r) => r.techniqueId === t.id))).map(({ technique }) => {
        const path = pathOf(technique, byId);
        return { value: technique.id, label: path.length ? `${technique.name} (${path.join(" › ")})` : technique.name };
      }),
    [techniques, byId, rows],
  );
  const change = (key: string, fields: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...fields } : r)));
  const add = () =>
    setRows((all) => [
      ...all,
      { key: crypto.randomUUID(), block: "technique", techniqueId: null, title: "", notes: "", planItemId: null, systemStepId: null },
    ]);
  // A system drilled: each of its steps, linked to it so it counts toward the system.
  const addSystem = (id: string | null) => {
    const system = systems.find((s) => s.id === id);
    if (!system) return;
    setRows((all) => [
      ...all.filter((r) => r.techniqueId || r.title.trim() || r.notes.trim()),
      ...system.steps.map((step) => ({
        key: crypto.randomUUID(),
        block: "drill" as Block,
        techniqueId: step.technique_id,
        title: step.technique_id ? "" : (step.title ?? ""),
        notes: "",
        planItemId: null,
        systemStepId: step.id,
      })),
    ]);
  };

  function submit() {
    const kept = rows.filter((r) => r.techniqueId || r.title.trim() || r.notes.trim());
    if (kept.some((r) => !r.techniqueId && !r.title.trim())) return setProblem("Pick a technique or write a title for each");
    setProblem(null);
    save.mutate(
      {
        activityId,
        body: kept.map((r) => ({
          block: r.block,
          technique_id: r.techniqueId,
          plan_item_id: r.planItemId,
          system_step_id: r.systemStepId,
          title: r.techniqueId ? null : r.title.trim(),
          notes: r.notes.trim() || null,
        })),
      },
      { onSuccess: onDone },
    );
  }

  return (
    <Stack>
      {rows.map((row, index) => (
        <Stack key={row.key} gap={6}>
          {index > 0 && <Divider />}
          <Group gap="xs" wrap="nowrap" align="flex-end">
            <Select
              label="Technique"
              placeholder="From the library"
              data={options}
              value={row.techniqueId}
              onChange={(value) => change(row.key, { techniqueId: value })}
              searchable
              clearable
              nothingFoundMessage="Not in the library: write a title"
              style={{ flex: 1 }}
            />
            <ActionIcon variant="subtle" color="red" mb={4} onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))} aria-label="Remove">
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
          {!row.techniqueId && (
            <TextInput placeholder="Or a title, e.g. Positional rounds from mount" aria-label="Title" value={row.title} onChange={(e) => change(row.key, { title: e.currentTarget.value })} />
          )}
          <Group grow>
            <Select aria-label="Kind of block" data={BLOCKS} value={row.block} onChange={(value) => value && change(row.key, { block: value as Block })} allowDeselect={false} size="xs" />
            <TextInput size="xs" placeholder="A note" aria-label="Note" value={row.notes} onChange={(e) => change(row.key, { notes: e.currentTarget.value })} />
          </Group>
        </Stack>
      ))}
      <Button variant="light" leftSection={<IconPlus size={16} />} onClick={add}>
        Add a technique
      </Button>
      {systems.length > 0 && (
        <Select
          label="Drilled a system?"
          description="Adds each of its techniques, and counts toward the system"
          placeholder="Add a system"
          data={systems.map((s) => ({ value: s.id, label: s.name }))}
          value={null}
          onChange={addSystem}
          searchable
        />
      )}
      {(problem || save.error) && <Alert color="red">{problem ?? save.error?.message}</Alert>}
      <Button onClick={submit} loading={save.isPending}>
        Save
      </Button>
    </Stack>
  );
}
