import {
  Alert,
  Badge,
  Button,
  Card,
  Center,
  Container,
  Divider,
  Group,
  Loader,
  Progress,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconPlus, IconTarget } from "@tabler/icons-react";
import { useState } from "react";
import { useActivityTypes } from "../api/activities";
import type { Goal, Milestone } from "../api/client";
import { useGoals, useMilestones } from "../api/goals";
import { useMetrics } from "../api/measurements";
import { useRaces } from "../api/planning";
import { useExercises } from "../api/strength";
import { GoalFormModal } from "../components/goals/GoalFormModal";
import { MilestoneFormModal } from "../components/goals/MilestoneFormModal";
import { useUnits } from "../hooks/useUnits";
import { formatDayLabel, todayIso } from "../lib/dates";
import {
  describeProjection,
  describeTarget,
  formatGoalValue,
  goalStatus,
  MILESTONE_KINDS,
} from "../lib/goals";

function GoalCard({ goal, onOpen }: { goal: Goal; onOpen: () => void }) {
  const units = useUnits();
  const races = useRaces();
  const status = goalStatus(goal, todayIso());
  const target = describeTarget(goal, units);
  const race = goal.race_id ? races.data?.find((r) => r.id === goal.race_id) : undefined;
  // "Now 22.8% · from 28.4%", "Best 49:12", or what a completion goal hangs on.
  function describeProgress(): string | null {
    if (goal.kind === "completion") return race ? `${race.name} · ${formatDayLabel(race.date)}` : null;
    if (goal.current === null) return "Nothing logged toward it yet";
    const now = formatGoalValue(goal, goal.current, units);
    const from =
      goal.start_value !== null && goal.start_value !== goal.current
        ? formatGoalValue(goal, goal.start_value, units)
        : null;
    // How far is left, in the goal's own measure (all of them convert linearly).
    const toGo =
      goal.achieved_on || goal.target_value === null
        ? null
        : `${formatGoalValue(goal, Math.abs(goal.current - goal.target_value), units)} to go`;
    const parts =
      goal.kind === "metric"
        ? [`Now ${now}`, from && `from ${from}`, toGo]
        : [`Best ${now}`, from && `first ${from}`, toGo];
    return parts.filter(Boolean).join(" · ");
  }
  const detail = describeProgress();
  const projection = describeProjection(goal, todayIso());
  return (
    <UnstyledButton onClick={onOpen} display="block" w="100%">
      <Card withBorder padding="sm">
        <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
          <Stack gap={0} style={{ minWidth: 0 }}>
            <Text fw={600}>{goal.title}</Text>
            {/* Goals named after their target don't need it spelled out again. */}
            {target && !goal.title.toLowerCase().includes(target.toLowerCase()) && (
              <Text size="sm" c="dimmed">
                {target}
              </Text>
            )}
          </Stack>
          {status && (
            <Badge variant="light" color={status.color} style={{ flexShrink: 0 }}>
              {status.label}
            </Badge>
          )}
        </Group>
        {goal.fraction !== null && goal.kind !== "completion" && (
          <Progress
            mt="xs"
            value={goal.fraction * 100}
            color={goal.achieved_on ? "green" : undefined}
            aria-label={`${Math.round(goal.fraction * 100)}% of the way`}
          />
        )}
        {detail && (
          <Text size="xs" c="dimmed" mt={6}>
            {detail}
          </Text>
        )}
        {projection && (
          <Text
            size="xs"
            c={projection.tone === "good" ? "teal" : projection.tone === "warning" ? "orange" : "dimmed"}
          >
            {projection.text}
          </Text>
        )}
      </Card>
    </UnstyledButton>
  );
}

function milestoneStats(milestone: Milestone, typeName: string | undefined): string | null {
  if (milestone.sessions === null || !typeName) return null;
  const sessions = `${milestone.sessions} ${milestone.sessions === 1 ? "session" : "sessions"}`;
  const what = `${sessions} · ${milestone.hours} h of ${typeName}`;
  if (milestone.end_date) return what;
  return milestone.until && milestone.until < todayIso()
    ? `${what} until ${formatDayLabel(milestone.until)}`
    : `${what} since`;
}

/** Goals with their progress, and milestones with the training since each. */
export function GoalsPage() {
  const goals = useGoals();
  const milestones = useMilestones();
  const metrics = useMetrics();
  const exercises = useExercises();
  const races = useRaces();
  const types = useActivityTypes();
  const [goalModal, setGoalModal] = useState<{ opened: boolean; goal: Goal | null }>({ opened: false, goal: null });
  const [milestoneModal, setMilestoneModal] = useState<{ opened: boolean; milestone: Milestone | null }>({
    opened: false,
    milestone: null,
  });
  const [showArchived, setShowArchived] = useState(false);

  const all = goals.data ?? [];
  const active = all.filter((g) => !g.archived && !g.achieved_on);
  const achieved = all.filter((g) => !g.archived && g.achieved_on);
  const archived = all.filter((g) => g.archived);
  const typeName = (key: string | null) => types.data?.find((t) => t.key === key)?.name;
  const openGoal = (goal: Goal | null) => setGoalModal({ opened: true, goal });

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Goals</Title>
          <Button leftSection={<IconPlus size={18} />} onClick={() => openGoal(null)}>
            Add goal
          </Button>
        </Group>
        {goals.isError && <Alert color="red">{goals.error.message}</Alert>}
        {goals.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {goals.isSuccess && all.length === 0 && (
          <Stack align="center" gap="xs" py="md">
            <IconTarget size={32} stroke={1.5} />
            <Text c="dimmed" ta="center">
              Set a target for a measurement, a run time, a lift, or anything else, and see how far
              along you are.
            </Text>
          </Stack>
        )}
        {active.map((goal) => (
          <GoalCard key={goal.id} goal={goal} onOpen={() => openGoal(goal)} />
        ))}
        {achieved.length > 0 && (
          <>
            <Text fw={600} mt="sm">
              Achieved
            </Text>
            {achieved.map((goal) => (
              <GoalCard key={goal.id} goal={goal} onOpen={() => openGoal(goal)} />
            ))}
          </>
        )}
        {archived.length > 0 && (
          <Button variant="subtle" onClick={() => setShowArchived((s) => !s)}>
            {showArchived ? "Hide archived" : `Show archived (${archived.length})`}
          </Button>
        )}
        {showArchived && archived.map((goal) => <GoalCard key={goal.id} goal={goal} onOpen={() => openGoal(goal)} />)}

        <Group justify="space-between" mt="md">
          <Title order={3}>Milestones</Title>
          <Button
            variant="default"
            leftSection={<IconPlus size={18} />}
            onClick={() => setMilestoneModal({ opened: true, milestone: null })}
          >
            Add milestone
          </Button>
        </Group>
        {milestones.isSuccess && milestones.data.length === 0 && (
          <Text size="sm" c="dimmed">
            Promotions, gym memberships, firsts: dated, with the training since each.
          </Text>
        )}
        {milestones.isSuccess && milestones.data.length > 0 && (
          <Card withBorder padding="sm">
            {milestones.data.map((milestone, index) => {
              const stats = milestoneStats(milestone, typeName(milestone.activity_type));
              return (
                <div key={milestone.id}>
                  {index > 0 && <Divider />}
                  <UnstyledButton
                    display="block"
                    w="100%"
                    py={8}
                    onClick={() => setMilestoneModal({ opened: true, milestone })}
                  >
                    <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
                      <Stack gap={0} style={{ minWidth: 0 }}>
                        <Text fw={500}>{milestone.title}</Text>
                        <Text size="xs" c="dimmed">
                          {formatDayLabel(milestone.date)}
                          {milestone.end_date && ` – ${formatDayLabel(milestone.end_date)}`}
                        </Text>
                        {stats && <Text size="xs">{stats}</Text>}
                      </Stack>
                      <Badge variant="light" color="gray" style={{ flexShrink: 0 }}>
                        {MILESTONE_KINDS.find((k) => k.value === milestone.kind)?.label}
                      </Badge>
                    </Group>
                  </UnstyledButton>
                </div>
              );
            })}
          </Card>
        )}
      </Stack>
      <GoalFormModal
        opened={goalModal.opened}
        goal={goalModal.goal}
        metrics={metrics.data ?? []}
        exercises={exercises.data ?? []}
        races={races.data ?? []}
        onClose={() => setGoalModal((m) => ({ ...m, opened: false }))}
      />
      <MilestoneFormModal
        opened={milestoneModal.opened}
        milestone={milestoneModal.milestone}
        types={types.data ?? []}
        onClose={() => setMilestoneModal((m) => ({ ...m, opened: false }))}
      />
    </Container>
  );
}
