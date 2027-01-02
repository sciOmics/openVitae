import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconBarbell, IconPencil, IconPlayerPlay, IconPlus, IconSparkles } from "@tabler/icons-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import type { WorkoutTemplate } from "../api/client";
import { useCoachSettings } from "../api/coach";
import { useTemplates, useUpNext } from "../api/strength";
import { useStartWorkout } from "../hooks/useStartWorkout";
import { formatDayLabel } from "../lib/dates";
import { CancelWorkoutSheet } from "../components/strength/CancelWorkoutSheet";
import { DraftWorkoutModal } from "../components/strength/DraftWorkoutModal";
import { useFeatures } from "../lib/features";
import { clearDraft, emptyDraft, loadDraft, saveDraft } from "../lib/workoutDraft";

function TemplateCard({
  template,
  upNext,
  busy,
  disabled,
  onStart,
}: {
  template: WorkoutTemplate;
  upNext: boolean;
  busy: boolean;
  disabled: boolean;
  onStart: () => void;
}) {
  const sets = template.items.length;
  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Stack gap={2} style={{ minWidth: 0 }}>
          <Group gap="xs">
            <Text fw={600} truncate>
              {template.name}
            </Text>
            {upNext && <Badge variant="light">Up next</Badge>}
          </Group>
          <Text size="sm" c="dimmed">
            {sets} {sets === 1 ? "set" : "sets"}
            {template.last_done_on
              ? ` · last done ${formatDayLabel(template.last_done_on)}`
              : " · not done yet"}
          </Text>
        </Stack>
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            component={Link}
            to={`/workouts/templates/${template.id}`}
            variant="subtle"
            size="lg"
            aria-label={`Edit ${template.name}`}
          >
            <IconPencil size={18} />
          </ActionIcon>
          <Button
            leftSection={<IconPlayerPlay size={16} />}
            loading={busy}
            disabled={disabled || sets === 0}
            onClick={onStart}
          >
            Start
          </Button>
        </Group>
      </Group>
    </Card>
  );
}

export function WorkoutsPage() {
  const templates = useTemplates();
  const suggest = useUpNext().on;
  const navigate = useNavigate();
  const [inProgress, setInProgress] = useState(() => loadDraft("new"));
  const [cancelling, setCancelling] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const coach = useCoachSettings();
  const { on } = useFeatures();
  const { start, starting } = useStartWorkout();

  function startEmpty() {
    saveDraft(emptyDraft());
    navigate("/workouts/session");
  }

  const active = (templates.data ?? []).filter((t) => !t.archived);
  // Suggested templates first (when the next workout is suggested), then alphabetical.
  const ordered = suggest ? [...active].sort((a, b) => Number(b.up_next) - Number(a.up_next)) : active;

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Workouts</Title>
          <Group gap="xs">
            {coach.data?.configured && on("coach") && (
              <Button variant="default" leftSection={<IconSparkles size={18} />} onClick={() => setDrafting(true)}>
                Ask the coach
              </Button>
            )}
            <Button
              component={Link}
              to="/workouts/templates/new"
              variant="default"
              leftSection={<IconPlus size={18} />}
            >
              New template
            </Button>
          </Group>
        </Group>
        <DraftWorkoutModal opened={drafting} canStart={!inProgress} onClose={() => setDrafting(false)} />

        {inProgress && (
          <Alert icon={<IconBarbell />} title="Workout in progress">
            <Group justify="space-between" gap="xs">
              <Text size="sm">
                {inProgress.title}, started{" "}
                {new Date(inProgress.startedAt).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </Text>
              <Group gap="xs">
                <Button size="xs" variant="default" onClick={() => setCancelling(true)}>
                  Cancel
                </Button>
                <Button size="xs" component={Link} to="/workouts/session">
                  Resume
                </Button>
              </Group>
            </Group>
          </Alert>
        )}
        {inProgress && (
          <CancelWorkoutSheet
            draft={inProgress}
            opened={cancelling}
            onClose={() => setCancelling(false)}
            onConfirm={() => {
              clearDraft("new");
              setCancelling(false);
              setInProgress(null);
            }}
          />
        )}

        {templates.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {templates.isError && <Alert color="red">{templates.error.message}</Alert>}
        {templates.isSuccess && active.length === 0 && (
          <Text c="dimmed" ta="center" py="md">
            No templates yet. Create one for each workout you repeat, with its exercises in
            order.
          </Text>
        )}
        {ordered.map((template) => (
          <TemplateCard
            key={template.id}
            template={template}
            upNext={suggest && template.up_next}
            busy={starting === template.id}
            disabled={Boolean(inProgress) || starting !== null}
            onStart={() => start(template)}
          />
        ))}

        <Group justify="space-between">
          <Button
            variant="subtle"
            leftSection={<IconPlus size={16} />}
            onClick={startEmpty}
            disabled={Boolean(inProgress)}
          >
            Empty workout
          </Button>
          <Group gap="md">
            <Anchor component={Link} to="/workouts/trends" size="sm">
              Trends
            </Anchor>
            <Anchor component={Link} to="/workouts/exercises" size="sm">
              Exercise library
            </Anchor>
          </Group>
        </Group>
        {inProgress && (
          <Text size="xs" c="dimmed">
            Finish or cancel the workout in progress to start another.
          </Text>
        )}
      </Stack>
    </Container>
  );
}
