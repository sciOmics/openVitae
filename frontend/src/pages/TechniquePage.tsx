import { Alert, Anchor, Badge, Button, Card, Center, Container, Divider, Group, Loader, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { IconEdit, IconPlus } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useTechnique, useTechniques, useTechniqueSystems } from "../api/techniques";
import { BackLink } from "../components/BackLink";
import { LevelBadge, LinkList, NotesText } from "../components/techniques/TechniqueBits";
import { TechniqueFormModal } from "../components/techniques/TechniqueFormModal";
import { formatDayLabel } from "../lib/dates";
import { blockLabel, childrenOf, kindLabel } from "../lib/techniques";

/** One entry of the library: its notes and links, what sits under it, and the sessions that
 * covered it. */
export function TechniquePage() {
  const { techniqueId } = useParams();
  const navigate = useNavigate();
  const detail = useTechnique(techniqueId);
  const library = useTechniques();
  const systems = useTechniqueSystems();
  const [form, setForm] = useState<{ opened: boolean; editing: boolean }>({ opened: false, editing: true });
  const techniques = useMemo(() => library.data ?? [], [library.data]);
  const byId = useMemo(() => new Map(techniques.map((t) => [t.id, t])), [techniques]);

  if (detail.isError && detail.error.message.toLowerCase().includes("not found")) {
    return <Navigate to="/martial-arts/techniques" replace />;
  }
  const technique = detail.data;
  const ancestors = [];
  for (let parent = technique?.parent_id ? byId.get(technique.parent_id) : undefined; parent && ancestors.length < 20; ) {
    ancestors.unshift(parent);
    parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
  }
  const below = technique ? (childrenOf(techniques).get(technique.id) ?? []).filter((t) => !t.archived) : [];
  // The systems it starts or is a step of.
  const inSystems = technique
    ? (systems.data ?? []).filter(
        (s) => !s.archived && (s.start_id === technique.id || s.steps.some((step) => step.technique_id === technique.id)),
      )
    : [];

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/martial-arts/techniques" label="Techniques" />
        {detail.isError && <Alert color="red">{detail.error.message}</Alert>}
        {!technique ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : (
          <>
            <div>
              {ancestors.length > 0 && (
                <Text size="xs" c="dimmed">
                  {ancestors.map((a, i) => (
                    <span key={a.id}>
                      {i > 0 && " › "}
                      <Anchor component={Link} to={`/martial-arts/techniques/${a.id}`} inherit c="dimmed">
                        {a.name}
                      </Anchor>
                    </span>
                  ))}
                </Text>
              )}
              <Group justify="space-between" wrap="nowrap" align="flex-start">
                <Title order={2}>{technique.name}</Title>
                <Button
                  variant="default"
                  size="xs"
                  leftSection={<IconEdit size={14} />}
                  onClick={() => setForm({ opened: true, editing: true })}
                  style={{ flexShrink: 0 }}
                >
                  Edit
                </Button>
              </Group>
              <Group gap={6} mt={4}>
                <LevelBadge level={technique.level} />
                {technique.kind && (
                  <Badge size="xs" variant="outline" color="gray">
                    {kindLabel(technique.kind)}
                  </Badge>
                )}
                {technique.archived && (
                  <Badge size="xs" variant="light" color="gray">
                    Archived
                  </Badge>
                )}
                <Text size="xs" c="dimmed">
                  {technique.practiced === 0
                    ? "Not practiced yet"
                    : `Practiced in ${technique.practiced} ${technique.practiced === 1 ? "session" : "sessions"}`}
                </Text>
              </Group>
            </div>

            {(technique.notes || technique.links.length > 0) && (
              <Card withBorder padding="sm">
                <Stack gap="xs">
                  {technique.notes && <NotesText text={technique.notes} />}
                  <LinkList links={technique.links} />
                </Stack>
              </Card>
            )}

            <Card withBorder padding="sm" component="section" aria-label="Under it">
              <Group justify="space-between" mb={4}>
                <Text fw={600}>Under it</Text>
                <Button
                  size="xs"
                  variant="light"
                  leftSection={<IconPlus size={14} />}
                  onClick={() => setForm({ opened: true, editing: false })}
                >
                  Add
                </Button>
              </Group>
              {below.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Nothing yet: add the techniques from this position, or variations of this one.
                </Text>
              ) : (
                below.map((child, index) => (
                  <div key={child.id}>
                    {index > 0 && <Divider />}
                    <UnstyledButton component={Link} to={`/martial-arts/techniques/${child.id}`} display="block" w="100%" py={6}>
                      <Group gap={6} wrap="nowrap">
                        <Text size="sm" truncate>
                          {child.name}
                        </Text>
                        <LevelBadge level={child.level} />
                      </Group>
                    </UnstyledButton>
                  </div>
                ))
              )}
            </Card>

            {inSystems.length > 0 && (
              <Card withBorder padding="sm" component="section" aria-label="In systems">
                <Text fw={600} mb={4}>
                  In systems
                </Text>
                {inSystems.map((system, index) => (
                  <div key={system.id}>
                    {index > 0 && <Divider />}
                    <Anchor component={Link} to={`/martial-arts/systems/${system.id}`} size="sm" display="block" py={6}>
                      {system.name}
                    </Anchor>
                  </div>
                ))}
              </Card>
            )}

            <Card withBorder padding="sm" component="section" aria-label="Sessions">
              <Text fw={600} mb={4}>
                Sessions
              </Text>
              {technique.sessions.length === 0 ? (
                <Text size="sm" c="dimmed">
                  None yet. Sessions logged from a class plan, or with this added on their page,
                  show here.
                </Text>
              ) : (
                technique.sessions.map((session, index) => (
                  <div key={`${session.activity_id}-${index}`}>
                    {index > 0 && <Divider />}
                    <UnstyledButton component={Link} to={`/activities/${session.activity_id}`} display="block" w="100%" py={6}>
                      <Group justify="space-between" wrap="nowrap" gap="xs">
                        <Text size="sm" truncate>
                          {session.title}
                        </Text>
                        <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                          {formatDayLabel(session.date)}
                        </Text>
                      </Group>
                      {session.block !== "technique" && (
                        <Text size="xs" c="dimmed">
                          {blockLabel(session.block)}
                        </Text>
                      )}
                      {session.notes && <NotesText text={session.notes} size="xs" />}
                    </UnstyledButton>
                  </div>
                ))
              )}
            </Card>
          </>
        )}
      </Stack>
      {technique && (
        <TechniqueFormModal
          opened={form.opened}
          technique={form.editing ? technique : null}
          techniques={techniques}
          defaults={{ parent_id: technique.id, discipline: technique.discipline }}
          onClose={() => setForm((f) => ({ ...f, opened: false }))}
          onDeleted={() => navigate("/martial-arts/techniques", { replace: true })}
        />
      )}
    </Container>
  );
}
