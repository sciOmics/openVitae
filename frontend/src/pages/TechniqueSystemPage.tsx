import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Spoiler,
  Stack,
  Text,
  TextInput,
  Textarea,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { IconArrowDown, IconEdit, IconFlag } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useCreateActivity } from "../api/activities";
import type { Technique, TechniqueSystem } from "../api/client";
import { useSetCovered, useTechniques, useTechniqueSystems } from "../api/techniques";
import { BackLink } from "../components/BackLink";
import { LevelBadge, LinkList, NotesText } from "../components/techniques/TechniqueBits";
import { todayIso } from "../lib/dates";
import { drillPayload, startName, stepName, systemSummary } from "../lib/techniqueSystems";

export function TechniqueSystemPage() {
  const { systemId } = useParams();
  const systems = useTechniqueSystems();
  const techniques = useTechniques();
  if (systems.isError) return <Alert color="red">{systems.error.message}</Alert>;
  if (!systems.data || !techniques.data) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const system = systems.data.find((s) => s.id === systemId);
  if (!system) return <Alert color="red">System not found.</Alert>;
  return <SystemView system={system} techniques={techniques.data} />;
}

function SystemView({ system, techniques }: { system: TechniqueSystem; techniques: Technique[] }) {
  const navigate = useNavigate();
  const [logging, setLogging] = useState(false);
  const byId = useMemo(() => new Map(techniques.map((t) => [t.id, t])), [techniques]);
  const start = startName(system, byId);
  const startTechnique = system.start_id ? byId.get(system.start_id) : undefined;

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/martial-arts/techniques?tab=systems" label="Systems" />
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <div style={{ minWidth: 0 }}>
            <Title order={2}>{system.name}</Title>
            <Text size="sm" c="dimmed">
              {systemSummary(system, byId)}
            </Text>
          </div>
          <Button
            component={Link}
            to={`/martial-arts/systems/${system.id}/edit`}
            variant="default"
            size="xs"
            leftSection={<IconEdit size={14} />}
            style={{ flexShrink: 0 }}
          >
            Edit
          </Button>
        </Group>
        <Button onClick={() => setLogging(true)} disabled={system.steps.length === 0}>
          Log a drill
        </Button>

        <Stack gap={6} component="ol" aria-label="The chain" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {start && (
            <li>
              <Group gap="xs" wrap="nowrap" px="sm" py={4}>
                <ThemeIcon variant="light" size="md" radius="xl" aria-hidden>
                  <IconFlag size={16} />
                </ThemeIcon>
                <Text size="sm">
                  Starts from{" "}
                  {startTechnique ? (
                    <Anchor component={Link} to={`/martial-arts/techniques/${startTechnique.id}`} inherit fw={600}>
                      {start}
                    </Anchor>
                  ) : (
                    <Text span inherit fw={600}>
                      {start}
                    </Text>
                  )}
                </Text>
              </Group>
            </li>
          )}
          {system.steps.map((step, index) => {
            const technique = step.technique_id ? byId.get(step.technique_id) : undefined;
            const name = stepName(step.technique_id, step.title, byId);
            return (
              <li key={step.id}>
                {index > 0 && (
                  <Group gap={6} wrap="nowrap" pl={18} py={4}>
                    <IconArrowDown size={16} color="var(--mantine-primary-color-filled)" aria-hidden />
                    <Text size="sm" c="dimmed">
                      {step.reaction ? (
                        <>
                          <Text span inherit fw={600} c="var(--mantine-color-text)">
                            If
                          </Text>{" "}
                          {step.reaction.charAt(0).toLowerCase() + step.reaction.slice(1)}
                        </>
                      ) : (
                        "Then"
                      )}
                    </Text>
                  </Group>
                )}
                <Card withBorder padding="sm" component="section" aria-label={name}>
                  <Group gap="sm" wrap="nowrap" align="flex-start">
                    <ThemeIcon variant="light" size="md" radius="xl" aria-hidden>
                      <Text size="sm" fw={700}>
                        {index + 1}
                      </Text>
                    </ThemeIcon>
                    <Stack gap={4} style={{ minWidth: 0, flex: 1 }}>
                      <Group gap={6} wrap="nowrap">
                        {technique ? (
                          <Anchor component={Link} to={`/martial-arts/techniques/${technique.id}`} fw={600} truncate>
                            {name}
                          </Anchor>
                        ) : (
                          <Text fw={600} truncate>
                            {name}
                          </Text>
                        )}
                        <LevelBadge level={technique?.level} />
                      </Group>
                      {step.notes && <NotesText text={step.notes} size="sm" />}
                      {technique?.notes && (
                        <Spoiler maxHeight={66} showLabel="More" hideLabel="Less">
                          <NotesText text={technique.notes} size="sm" c="dimmed" />
                        </Spoiler>
                      )}
                      {technique && <LinkList links={technique.links} />}
                    </Stack>
                  </Group>
                </Card>
              </li>
            );
          })}
        </Stack>

        {(system.notes || system.links.length > 0) && (
          <Card withBorder padding="sm">
            <Text fw={600} mb={4}>
              Notes
            </Text>
            <Stack gap="xs">
              {system.notes && <NotesText text={system.notes} />}
              <LinkList links={system.links} />
            </Stack>
          </Card>
        )}
        <Text size="xs" c="dimmed">
          Drilled it in a class? Add it to that session's techniques, and it counts here too.
        </Text>
      </Stack>
      <Modal opened={logging} onClose={() => setLogging(false)} title="Log a drill">
        {logging && (
          <DrillForm
            system={system}
            onSaved={(activityId) => navigate(`/activities/${activityId}`, { replace: true })}
          />
        )}
      </Modal>
    </Container>
  );
}

function DrillForm({ system, onSaved }: { system: TechniqueSystem; onSaved: (activityId: string) => void }) {
  const create = useCreateActivity();
  const setCovered = useSetCovered();
  const [date, setDate] = useState(todayIso());
  const [minutes, setMinutes] = useState<number | string>("");
  const [rpe, setRpe] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const error = create.error ?? setCovered.error;

  async function save() {
    const { activity, covered } = drillPayload(system, {
      date,
      minutes: minutes === "" ? null : Number(minutes),
      rpe: rpe ? Number(rpe) : null,
      notes,
    });
    const saved = await create.mutateAsync(activity);
    await setCovered.mutateAsync({ activityId: saved.id, body: covered });
    onSaved(saved.id);
  }

  return (
    <Stack>
      {error && <Alert color="red">{error.message}</Alert>}
      <SimpleGrid cols={2}>
        <TextInput label="Day" type="date" value={date} onChange={(e) => setDate(e.currentTarget.value)} />
        <NumberInput label="Minutes" min={1} max={720} allowDecimal={false} value={minutes} onChange={setMinutes} />
      </SimpleGrid>
      <Select
        label="Effort"
        description="1 (very easy) to 10 (all out)"
        placeholder="Not rated"
        data={Array.from({ length: 10 }, (_, i) => String(i + 1))}
        value={rpe}
        onChange={setRpe}
        clearable
      />
      <Textarea label="Notes" autosize minRows={2} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
      <Text size="sm" c="dimmed">
        Logged as a session with each of its {system.steps.length} techniques drilled.
      </Text>
      <Button onClick={() => void save()} loading={create.isPending || setCovered.isPending} disabled={!date}>
        Save
      </Button>
    </Stack>
  );
}
