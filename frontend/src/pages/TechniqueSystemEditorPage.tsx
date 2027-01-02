import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useActivityTypes } from "../api/activities";
import type { Technique, TechniqueSystem, TechniqueSystemInput } from "../api/client";
import { useDeleteTechniqueSystem, useSaveTechniqueSystem, useTechniques, useTechniqueSystems } from "../api/techniques";
import { BackLink } from "../components/BackLink";
import { martialArtsOptions } from "../lib/activityTypes";
import { flatten, pathOf, readLinks } from "../lib/techniques";

type Step = {
  key: string;
  id: string | null;
  techniqueId: string | null;
  title: string;
  reaction: string;
  notes: string;
};

function newStep(): Step {
  return { key: crypto.randomUUID(), id: null, techniqueId: null, title: "", reaction: "", notes: "" };
}

export function TechniqueSystemEditorPage() {
  const { systemId } = useParams();
  const systems = useTechniqueSystems();
  const techniques = useTechniques();
  if (!systems.data || !techniques.data) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const system = systems.data.find((s) => s.id === systemId);
  if (systemId && !system) return <Alert color="red">System not found.</Alert>;
  return <Editor key={system?.id ?? "new"} system={system} techniques={techniques.data} />;
}

function Editor({ system, techniques }: { system: TechniqueSystem | undefined; techniques: Technique[] }) {
  const navigate = useNavigate();
  const types = useActivityTypes();
  const save = useSaveTechniqueSystem();
  const remove = useDeleteTechniqueSystem();
  const [name, setName] = useState(system?.name ?? "");
  const [discipline, setDiscipline] = useState(system?.discipline ?? "bjj");
  const [startId, setStartId] = useState<string | null>(system?.start_id ?? null);
  const [startTitle, setStartTitle] = useState(system?.start_title ?? "");
  const [notes, setNotes] = useState(system?.notes ?? "");
  const [links, setLinks] = useState((system?.links ?? []).join("\n"));
  const [archived, setArchived] = useState(system?.archived ?? false);
  const [steps, setSteps] = useState<Step[]>(
    system?.steps.map((step) => ({
      key: step.id,
      id: step.id,
      techniqueId: step.technique_id,
      title: step.title ?? "",
      reaction: step.reaction ?? "",
      notes: step.notes ?? "",
    })) ?? [newStep(), newStep()],
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const byId = useMemo(() => new Map(techniques.map((t) => [t.id, t])), [techniques]);
  const options = useMemo(
    () =>
      flatten(techniques.filter((t) => !t.archived || t.id === startId || steps.some((s) => s.techniqueId === t.id))).map(
        ({ technique }) => {
          const path = pathOf(technique, byId);
          return { value: technique.id, label: path.length ? `${technique.name} (${path.join(" › ")})` : technique.name };
        },
      ),
    [techniques, byId, steps, startId],
  );

  const change = (key: string, fields: Partial<Step>) => setSteps((all) => all.map((s) => (s.key === key ? { ...s, ...fields } : s)));
  const move = (index: number, by: number) =>
    setSteps((all) => {
      const next = [...all];
      const [step] = next.splice(index, 1);
      next.splice(index + by, 0, step);
      return next;
    });

  function submit() {
    if (!name.trim()) return setProblem("Give the system a name");
    const kept = steps.filter((s) => s.techniqueId || s.title.trim() || s.reaction.trim() || s.notes.trim());
    if (kept.some((s) => !s.techniqueId && !s.title.trim())) return setProblem("Give each step a technique or a title");
    setProblem(null);
    const body: TechniqueSystemInput = {
      name: name.trim(),
      discipline,
      start_id: startId,
      start_title: startId ? null : startTitle.trim() || null,
      notes: notes.trim() || null,
      links: readLinks(links),
      archived,
      steps: kept.map((s, index) => ({
        id: s.id,
        technique_id: s.techniqueId,
        title: s.techniqueId ? null : s.title.trim(),
        reaction: index === 0 ? null : s.reaction.trim() || null,
        notes: s.notes.trim() || null,
      })),
    };
    save.mutate({ id: system?.id, body }, { onSuccess: (saved) => navigate(`/martial-arts/systems/${saved.id}`, { replace: true }) });
  }

  const error = problem ?? save.error?.message ?? remove.error?.message;
  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to={system ? `/martial-arts/systems/${system.id}` : "/martial-arts/techniques?tab=systems"} label={system ? system.name : "Systems"} />
        <Title order={2}>{system ? "Edit system" : "New system"}</Title>
        <Text size="sm" c="dimmed">
          A chain to drill: from a position, one technique after another, each with what your partner
          does that leads to it.
        </Text>
        <TextInput label="Name" placeholder="e.g. Closed guard attack chain" value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <Select
          label="Discipline"
          data={martialArtsOptions(types.data ?? [], discipline)}
          value={discipline}
          onChange={(value) => value && setDiscipline(value)}
          allowDeselect={false}
        />
        <Select
          label="Starts from"
          placeholder={options.length ? "A position from the library, or write one below" : "Your library is empty"}
          data={options}
          value={startId}
          onChange={setStartId}
          searchable
          clearable
          nothingFoundMessage="Not in the library"
        />
        {!startId && (
          <TextInput aria-label="Starts from, written in" placeholder="e.g. Closed guard" value={startTitle} onChange={(e) => setStartTitle(e.currentTarget.value)} />
        )}

        {steps.map((step, index) => {
          const technique = step.techniqueId ? byId.get(step.techniqueId) : undefined;
          return (
            <Card key={step.key} withBorder padding="sm" component="section" aria-label={`Step ${index + 1}`}>
              <Stack gap="xs">
                <Group justify="space-between" wrap="nowrap">
                  <Text fw={600}>Step {index + 1}</Text>
                  <Group gap={2} wrap="nowrap">
                    <ActionIcon variant="subtle" color="gray" disabled={index === 0} onClick={() => move(index, -1)} aria-label="Move up">
                      <IconArrowUp size={16} />
                    </ActionIcon>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      disabled={index === steps.length - 1}
                      onClick={() => move(index, 1)}
                      aria-label="Move down"
                    >
                      <IconArrowDown size={16} />
                    </ActionIcon>
                    <ActionIcon variant="subtle" color="red" onClick={() => setSteps((all) => all.filter((s) => s.key !== step.key))} aria-label="Remove step">
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Group>
                </Group>
                {index > 0 && (
                  <TextInput
                    label="What leads here"
                    description="What your partner does after the step before"
                    placeholder="e.g. They pull the elbow free"
                    value={step.reaction}
                    onChange={(e) => change(step.key, { reaction: e.currentTarget.value })}
                  />
                )}
                <Select
                  label="Technique"
                  placeholder={options.length ? "From the library, or write a title below" : "Your library is empty"}
                  data={options}
                  value={step.techniqueId}
                  onChange={(value) => change(step.key, { techniqueId: value })}
                  searchable
                  clearable
                  nothingFoundMessage="Not in the library"
                />
                {!technique && (
                  <TextInput
                    aria-label="Title"
                    placeholder="e.g. Omoplata"
                    value={step.title}
                    onChange={(e) => change(step.key, { title: e.currentTarget.value })}
                  />
                )}
                <Textarea
                  label="Notes for this step"
                  description={technique ? "Its notes in the library show too" : undefined}
                  autosize
                  minRows={1}
                  value={step.notes}
                  onChange={(e) => change(step.key, { notes: e.currentTarget.value })}
                />
              </Stack>
            </Card>
          );
        })}
        <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setSteps((all) => [...all, newStep()])}>
          Add step
        </Button>

        <Textarea label="Notes" autosize minRows={1} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
        <Textarea
          label="Links"
          description="Videos of the whole chain, one to a line"
          autosize
          minRows={1}
          value={links}
          onChange={(e) => setLinks(e.currentTarget.value)}
        />
        {system && <Switch label="Archived" checked={archived} onChange={(e) => setArchived(e.currentTarget.checked)} />}
        {error && <Alert color="red">{error}</Alert>}
        <Button onClick={submit} loading={save.isPending}>
          Save system
        </Button>
        {system &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button
                color="red"
                loading={remove.isPending}
                onClick={() =>
                  remove.mutate(system.id, { onSuccess: () => navigate("/martial-arts/techniques?tab=systems", { replace: true }) })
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
              Delete system
            </Button>
          ))}
      </Stack>
    </Container>
  );
}
