import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Modal,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { IconArrowDown, IconArrowUp, IconClipboardText, IconPlus, IconTrash } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useActivityTypes } from "../api/activities";
import type { Block, SessionPlan, SessionPlanInput, Technique } from "../api/client";
import { useDeleteSessionPlan, useSaveSessionPlan, useSessionPlans, useTechniques, useTechniqueSystems } from "../api/techniques";
import { BackLink } from "../components/BackLink";

import { martialArtsOptions } from "../lib/activityTypes";
import { BLOCKS, flatten, parsePlanNotes, pathOf, readLinks } from "../lib/techniques";

type Line = {
  key: string;
  id: string | null;
  block: Block;
  techniqueId: string | null;
  title: string;
  minutes: number | string;
  notes: string;
};

function newLine(fields: Partial<Line> = {}): Line {
  return { key: crypto.randomUUID(), id: null, block: "technique", techniqueId: null, title: "", minutes: "", notes: "", ...fields };
}

export function SessionPlanEditorPage() {
  const { planId } = useParams();
  const plans = useSessionPlans();
  const techniques = useTechniques();
  if (!plans.data || !techniques.data) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const plan = plans.data.find((p) => p.id === planId);
  if (planId && !plan) return <Alert color="red">Plan not found.</Alert>;
  return <Editor key={plan?.id ?? "new"} plan={plan} techniques={techniques.data} />;
}

function Editor({ plan, techniques }: { plan: SessionPlan | undefined; techniques: Technique[] }) {
  const navigate = useNavigate();
  const types = useActivityTypes();
  const save = useSaveSessionPlan();
  const remove = useDeleteSessionPlan();
  const systems = (useTechniqueSystems().data ?? []).filter((s) => !s.archived && s.steps.length > 0);
  const [name, setName] = useState(plan?.name ?? "");
  const [discipline, setDiscipline] = useState(plan?.discipline ?? "bjj");
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const [links, setLinks] = useState((plan?.links ?? []).join("\n"));
  const [archived, setArchived] = useState(plan?.archived ?? false);
  const [lines, setLines] = useState<Line[]>(
    plan?.items.map((item) => ({
      key: item.id,
      id: item.id,
      block: item.block,
      techniqueId: item.technique_id,
      title: item.title ?? "",
      minutes: item.minutes ?? "",
      notes: item.notes ?? "",
    })) ?? [newLine({ block: "warmup", title: "Warm-up", minutes: 10 })],
  );
  const [paste, setPaste] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const byId = useMemo(() => new Map(techniques.map((t) => [t.id, t])), [techniques]);
  const options = useMemo(
    () =>
      flatten(techniques.filter((t) => !t.archived || lines.some((l) => l.techniqueId === t.id))).map(({ technique }) => {
        const path = pathOf(technique, byId);
        return { value: technique.id, label: path.length ? `${technique.name} (${path.join(" › ")})` : technique.name };
      }),
    [techniques, byId, lines],
  );
  const total = lines.reduce((sum, l) => sum + (Number(l.minutes) || 0), 0);

  const change = (key: string, fields: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...fields } : l)));
  const move = (index: number, by: number) =>
    setLines((all) => {
      const next = [...all];
      const [line] = next.splice(index, 1);
      next.splice(index + by, 0, line);
      return next;
    });

  function fromNotes(text: string) {
    const parsed = parsePlanNotes(text);
    const byName = new Map(techniques.filter((t) => !t.archived).map((t) => [t.name.toLowerCase(), t]));
    const added = parsed.blocks.map((block) => {
      const match = byName.get(block.title.toLowerCase());
      return newLine({ techniqueId: match?.id ?? null, title: match ? "" : block.title, notes: block.notes });
    });
    setLines((all) => [...all.filter((l) => l.techniqueId || l.title.trim() || l.notes.trim()), ...added]);
    if (parsed.notes) setNotes((n) => (n ? `${n}\n${parsed.notes}` : parsed.notes));
    if (parsed.links.length) setLinks((l) => [...readLinks(l), ...parsed.links].join("\n"));
    if (!name && parsed.blocks.length) setName(parsed.blocks.map((b) => b.title).join(" and ").slice(0, 100));
    setPaste(null);
  }

  // A system in the plan: each step a drill block, with what leads to it as the note.
  function addSystem(id: string | null) {
    const system = systems.find((s) => s.id === id);
    if (!system) return;
    const added = system.steps.map((step, index) =>
      newLine({
        block: "drill",
        techniqueId: step.technique_id,
        title: step.technique_id ? "" : (step.title ?? ""),
        notes: [index === 0 ? system.name : step.reaction ? `If ${step.reaction.charAt(0).toLowerCase()}${step.reaction.slice(1)}` : "", step.notes ?? ""]
          .filter(Boolean)
          .join("\n"),
      }),
    );
    setLines((all) => [...all.filter((l) => l.techniqueId || l.title.trim() || l.notes.trim()), ...added]);
  }

  function submit() {
    if (!name.trim()) return setProblem("Give the plan a name");
    if (lines.some((l) => !l.techniqueId && !l.title.trim())) return setProblem("Give each block a technique or a title");
    setProblem(null);
    const body: SessionPlanInput = {
      name: name.trim(),
      discipline,
      notes: notes.trim() || null,
      links: readLinks(links),
      archived,
      items: lines.map((l) => ({
        id: l.id,
        block: l.block,
        technique_id: l.techniqueId,
        title: l.techniqueId ? null : l.title.trim(),
        minutes: l.minutes === "" ? null : Number(l.minutes),
        notes: l.notes.trim() || null,
      })),
    };
    save.mutate({ id: plan?.id, body }, { onSuccess: (saved) => navigate(`/martial-arts/plans/${saved.id}`, { replace: true }) });
  }

  const error = problem ?? save.error?.message ?? remove.error?.message;
  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to={plan ? `/martial-arts/plans/${plan.id}` : "/martial-arts/techniques?tab=plans"} label={plan ? plan.name : "Class plans"} />
        <Group justify="space-between">
          <Title order={2}>{plan ? "Edit plan" : "New plan"}</Title>
          <Button variant="default" size="xs" leftSection={<IconClipboardText size={14} />} onClick={() => setPaste("")}>
            Paste notes
          </Button>
        </Group>
        <TextInput label="Name" placeholder="e.g. Collar tie and snatch single" value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <Select
          label="Discipline"
          data={martialArtsOptions(types.data ?? [], discipline)}
          value={discipline}
          onChange={(value) => value && setDiscipline(value)}
          allowDeselect={false}
        />

        {lines.map((line, index) => {
          const technique = line.techniqueId ? byId.get(line.techniqueId) : undefined;
          return (
            <Card key={line.key} withBorder padding="sm" component="section" aria-label={`Block ${index + 1}`}>
              <Stack gap="xs">
                <Group justify="space-between" wrap="nowrap">
                  <Select
                    aria-label="Kind of block"
                    data={BLOCKS}
                    value={line.block}
                    onChange={(value) => value && change(line.key, { block: value as Block })}
                    allowDeselect={false}
                    size="xs"
                    w={190}
                  />
                  <Group gap={2} wrap="nowrap">
                    <ActionIcon variant="subtle" color="gray" disabled={index === 0} onClick={() => move(index, -1)} aria-label="Move up">
                      <IconArrowUp size={16} />
                    </ActionIcon>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      disabled={index === lines.length - 1}
                      onClick={() => move(index, 1)}
                      aria-label="Move down"
                    >
                      <IconArrowDown size={16} />
                    </ActionIcon>
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      onClick={() => setLines((all) => all.filter((l) => l.key !== line.key))}
                      aria-label="Remove block"
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Group>
                </Group>
                <Select
                  label="From the library"
                  placeholder={options.length ? "Pick a technique, or write a title below" : "Your library is empty"}
                  data={options}
                  value={line.techniqueId}
                  onChange={(value) => change(line.key, { techniqueId: value })}
                  searchable
                  clearable
                  nothingFoundMessage="Not in the library"
                />
                {!technique && (
                  <TextInput
                    label="Title"
                    placeholder="e.g. Pummeling, or 3 × 5 min rounds"
                    value={line.title}
                    onChange={(e) => change(line.key, { title: e.currentTarget.value })}
                  />
                )}
                <Group grow align="flex-start">
                  <NumberInput
                    label="Minutes"
                    min={1}
                    max={600}
                    allowDecimal={false}
                    value={line.minutes}
                    onChange={(value) => change(line.key, { minutes: value })}
                  />
                </Group>
                <Textarea
                  label="Notes for this session"
                  description={technique ? "Its notes in the library show too" : undefined}
                  autosize
                  minRows={1}
                  value={line.notes}
                  onChange={(e) => change(line.key, { notes: e.currentTarget.value })}
                />
              </Stack>
            </Card>
          );
        })}
        <Group justify="space-between">
          <Group gap="xs">
            <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setLines((all) => [...all, newLine()])}>
              Add block
            </Button>
            {systems.length > 0 && (
              <Select
                aria-label="Add a system"
                placeholder="Add a system"
                data={systems.map((s) => ({ value: s.id, label: s.name }))}
                value={null}
                onChange={addSystem}
                searchable
                w={170}
              />
            )}
          </Group>
          {total > 0 && (
            <Text size="sm" c="dimmed">
              {total} min in all
            </Text>
          )}
        </Group>

        <Textarea label="Notes" autosize minRows={1} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
        <Textarea
          label="Links"
          description="Videos for the session, one to a line"
          autosize
          minRows={1}
          value={links}
          onChange={(e) => setLinks(e.currentTarget.value)}
        />
        {plan && <Switch label="Archived" checked={archived} onChange={(e) => setArchived(e.currentTarget.checked)} />}
        {error && <Alert color="red">{error}</Alert>}
        <Button onClick={submit} loading={save.isPending}>
          Save plan
        </Button>
        {plan &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button
                color="red"
                loading={remove.isPending}
                onClick={() =>
                  remove.mutate(plan.id, { onSuccess: () => navigate("/martial-arts/techniques?tab=plans", { replace: true }) })
                }
              >
                Delete it
              </Button>
              <Button variant="default" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </Group>
          ) : (
            <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
              Delete plan
            </Button>
          ))}
      </Stack>
      <Modal opened={paste !== null} onClose={() => setPaste(null)} title="Paste notes" size="lg">
        <Stack>
          <Text size="sm" c="dimmed">
            Each heading with a blank line after it (“Collar Tie:”) becomes a block, and the lines
            under it its notes. A heading that names something in your library is linked to it.
            Links on their own lines go with the plan.
          </Text>
          <Textarea autosize minRows={8} maxRows={16} value={paste ?? ""} onChange={(e) => setPaste(e.currentTarget.value)} data-autofocus />
          <Button disabled={!paste?.trim()} onClick={() => fromNotes(paste ?? "")}>
            Add blocks
          </Button>
        </Stack>
      </Modal>
    </Container>
  );
}
