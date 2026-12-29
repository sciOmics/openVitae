import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Center,
  Container,
  Divider,
  Group,
  Loader,
  Menu,
  SegmentedControl,
  Select,
  Skeleton,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconChevronDown, IconFlag, IconPencil, IconPlus, IconRepeat, IconSparkles } from "@tabler/icons-react";
import { lazy, Suspense, useState } from "react";
import { Link } from "react-router";
import { useActivities, useActivityTypes } from "../api/activities";
import type { Activity, PlannedWorkout, ScheduleSlot } from "../api/client";
import { useCoachSettings } from "../api/coach";
import { usePlannedWorkouts, usePlans, useRaces, useSchedule } from "../api/planning";
import { useTemplates } from "../api/strength";
import { ActivitiesTabs } from "../components/activities/ActivitiesTabs";
import { ActivityIcon } from "../components/activities/ActivityIcon";
import { PlanFormModal } from "../components/planning/PlanFormModal";
import { DraftPlanModal } from "../components/planning/DraftPlanModal";
import { PlannedFormModal } from "../components/planning/PlannedFormModal";
import { PlannedRow } from "../components/planning/PlannedRow";
import { ScheduledRow } from "../components/planning/ScheduledRow";
import { useUnits } from "../hooks/useUnits";
import {
  addDays,
  formatDayLabel,
  formatWeekday,
  formatWeekLabel,
  formatWeekRange,
  todayIso,
  weekDays,
  weekStartOf,
  type WeekStart,
} from "../lib/dates";
import { clashWarnings, findClashes, planSessions } from "../lib/clashes";
import {
  formatCountdown,
  nextRace,
  plannedName,
  scheduledFor,
  slotName,
  slotDefaults,
  weeklyTotals,
  type Lookup,
  type PlannedDefaults,
  type WeekTotals,
} from "../lib/planning";
import { formatDistance, type DistanceUnit } from "../lib/units";
import { useFeatures } from "../lib/features";

const TODAY_COLOR = "var(--mantine-primary-color-filled)";

/** Days from ``first`` to ``last``, both included. */
function dayCount(first: string, last: string): number {
  return Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1;
}

// Loaded on first visit: it carries the charting library.
const WeeklyVolumeChart = lazy(() =>
  import("../components/planning/WeeklyVolumeChart").then((m) => ({ default: m.WeeklyVolumeChart })),
);

/** Something logged that day that no planned workout asked for. */
function UnplannedRow({ activity, lookup, unit }: { activity: Activity; lookup: Lookup; unit: DistanceUnit }) {
  const facts = [
    activity.distance_m != null && formatDistance(activity.distance_m, unit, 1),
    activity.set_count > 0 && `${activity.set_count} sets`,
  ].filter(Boolean);
  return (
    <UnstyledButton component={Link} to={`/activities/${activity.id}`} display="block" py={6}>
      <Group wrap="nowrap" gap="sm" c="dimmed">
        <ActivityIcon type={activity.type} size={18} />
        <Text size="sm" truncate style={{ flex: 1, minWidth: 0 }}>
          {[activity.title || lookup.types.get(activity.type)?.name || activity.type, ...facts].join(" · ")}
        </Text>
        <Badge variant="outline" color="gray" style={{ flexShrink: 0 }}>
          Unplanned
        </Badge>
      </Group>
    </UnstyledButton>
  );
}

function WeekCard({
  week,
  planned,
  unplanned,
  slots,
  lookup,
  warnings,
  onOpen,
  onOpenSlot,
  onAdd,
}: {
  week: WeekTotals;
  planned: PlannedWorkout[];
  unplanned: Activity[];
  /** The weekly schedule, merged in on days the plan leaves open (none when a plan is chosen). */
  slots: ScheduleSlot[];
  lookup: Lookup;
  /** The clash check's warnings, by planned workout id or "slot:<id>:<date>". */
  warnings: Map<string, string>;
  onOpen: (planned: PlannedWorkout) => void;
  onOpenSlot: (date: string, slot: ScheduleSlot) => void;
  onAdd: (date: string) => void;
}) {
  const units = useUnits();
  const today = todayIso();
  // Past weeks list only the days something happened; this week and later list every day,
  // each with a button to plan something.
  const isPast = addDays(week.start, 6) < today;
  const days = weekDays(week.start).filter(
    (d) => !isPast || planned.some((p) => p.date === d) || unplanned.some((a) => a.date === d),
  );
  function dayEntries(day: string) {
    const dayPlanned = planned.filter((p) => p.date === day);
    const dayUnplanned = unplanned.filter((a) => a.date === day);
    // Past days keep a scheduled workout only when something fulfilled it.
    const scheduled = scheduledFor(day, slots, dayPlanned, dayUnplanned).filter(
      (entry) => day >= today || entry.activity,
    );
    const fulfilled = new Set(scheduled.map((entry) => entry.activity?.id));
    return {
      dayPlanned,
      scheduled,
      dayExtra: dayUnplanned.filter((a) => !fulfilled.has(a.id)),
    };
  }
  const summary = [
    week.total > 0 && `${week.done} of ${week.total} done`,
    week.plannedM > 0 && `${formatDistance(week.plannedM, units.distance, 0)} planned`,
  ].filter(Boolean);
  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" align="baseline" mb={4} gap="xs">
        <Group gap={8} align="baseline">
          <Text fw={600}>{formatWeekLabel(week.start, units.weekStart)}</Text>
          <Text size="sm" c="dimmed">
            {formatWeekRange(week.start)}
          </Text>
        </Group>
        <Text size="sm" c="dimmed">
          {summary.join(" · ")}
        </Text>
      </Group>
      {days.length === 0 && (
        <Text size="sm" c="dimmed" py={4}>
          Nothing planned or logged.
        </Text>
      )}
      {days.map((day, index) => {
        const { dayPlanned, scheduled, dayExtra } = dayEntries(day);
        const isToday = day === today;
        return (
          <div key={day}>
            {index > 0 && <Divider />}
            <Group wrap="nowrap" align="flex-start" gap="sm" py={2}>
              <Stack gap={0} w={36} pt={6} style={{ flexShrink: 0 }}>
                <Text size="xs" c={isToday ? TODAY_COLOR : "dimmed"} fw={isToday ? 700 : 400} lh={1.2}>
                  {formatWeekday(day)}
                </Text>
                <Text size="sm" fw={isToday ? 700 : 500} c={isToday ? TODAY_COLOR : undefined} lh={1.2}>
                  {Number(day.slice(8))}
                </Text>
              </Stack>
              <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                {dayPlanned.map((p) => (
                  <PlannedRow
                    key={p.id}
                    planned={p}
                    lookup={lookup}
                    unit={units.distance}
                    back="/plan"
                    warning={warnings.get(p.id)}
                    onOpen={() => onOpen(p)}
                  />
                ))}
                {scheduled.map((entry) => (
                  <ScheduledRow
                    key={entry.slot.id}
                    entry={entry}
                    date={day}
                    lookup={lookup}
                    unit={units.distance}
                    back="/plan"
                    warning={warnings.get(`slot:${entry.slot.id}:${day}`)}
                    onOpen={() => onOpenSlot(day, entry.slot)}
                  />
                ))}
                {dayExtra.map((a) => (
                  <UnplannedRow key={a.id} activity={a} lookup={lookup} unit={units.distance} />
                ))}
                {dayPlanned.length === 0 && scheduled.length === 0 && dayExtra.length === 0 && (
                  <Text size="sm" c="dimmed" py={6}>
                    {isToday ? "Rest day" : "Rest"}
                  </Text>
                )}
              </Stack>
              <ActionIcon
                variant="subtle"
                color="gray"
                mt={4}
                aria-label={`Plan a workout on ${formatDayLabel(day)}`}
                onClick={() => onAdd(day)}
              >
                <IconPlus size={16} />
              </ActionIcon>
            </Group>
          </div>
        );
      })}
    </Card>
  );
}

function VolumeTable({
  weeks,
  unit,
  weekStart,
}: {
  weeks: WeekTotals[];
  unit: DistanceUnit;
  weekStart: WeekStart;
}) {
  const thisWeek = weekStartOf(todayIso(), weekStart);
  return (
    <Table verticalSpacing="xs" style={{ fontVariantNumeric: "tabular-nums" }}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Week of</Table.Th>
          <Table.Th ta="right">Planned</Table.Th>
          <Table.Th ta="right">Done</Table.Th>
          <Table.Th ta="right">Workouts</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {weeks.map((week) => (
          <Table.Tr key={week.start}>
            <Table.Td>{formatDayLabel(week.start)}</Table.Td>
            <Table.Td ta="right">{week.plannedM > 0 ? formatDistance(week.plannedM, unit, 1) : "–"}</Table.Td>
            <Table.Td ta="right">
              {week.start > thisWeek ? "–" : formatDistance(week.actualM, unit, 1)}
            </Table.Td>
            <Table.Td ta="right">{week.total ? `${week.done} of ${week.total}` : "–"}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

type PlannedModal = { opened: boolean; planned: PlannedWorkout | null; defaults: PlannedDefaults };

/** Planned workouts week by week, with what was actually done next to them. */
export function PlanPage() {
  const units = useUnits();
  const types = useActivityTypes();
  const templates = useTemplates();
  const plans = usePlans();
  const races = useRaces();
  const schedule = useSchedule();
  const [planId, setPlanId] = useState<string | null>(null);
  const [earlier, setEarlier] = useState(1);
  const [later, setLater] = useState(5);
  const [view, setView] = useState("chart");
  const [plannedModal, setPlannedModal] = useState<PlannedModal>({
    opened: false,
    planned: null,
    defaults: { date: todayIso(), plan_id: null },
  });
  const [planModal, setPlanModal] = useState<{ opened: boolean; editing: boolean }>({
    opened: false,
    editing: false,
  });
  const [drafting, setDrafting] = useState(false);
  const coach = useCoachSettings();
  const { on } = useFeatures();

  const thisWeek = weekStartOf(todayIso(), units.weekStart);
  const plan = plans.data?.find((p) => p.id === planId);
  // A chosen plan shows its whole span; otherwise the weeks around this one.
  const first =
    plan?.first_date ? weekStartOf(plan.first_date, units.weekStart) : addDays(thisWeek, -7 * earlier);
  const last = plan?.last_date
    ? addDays(weekStartOf(plan.last_date, units.weekStart), 6)
    : addDays(thisWeek, 7 * later + 6);
  const planned = usePlannedWorkouts({ start: first, end: last, plan_id: planId ?? undefined });
  const activities = useActivities({ start: first, end: last });

  const lookup: Lookup = {
    types: new Map(types.data?.map((t) => [t.key, t])),
    templates: new Map(templates.data?.map((t) => [t.id, t])),
  };
  const items = planned.data ?? [];
  const linked = new Set(items.map((p) => p.activity?.id).filter(Boolean));
  // With a plan chosen, only its workouts are shown; otherwise also what was done unplanned.
  const unplanned = planId ? [] : (activities.data ?? []).filter((a) => !linked.has(a.id));
  const weeks = weeklyTotals(items, activities.data ?? [], first, last, units.weekStart);
  const upcoming = races.data ? nextRace(races.data) : undefined;
  const activePlans = (plans.data ?? []).filter((p) => !p.archived || p.id === planId);
  const loading = planned.isPending || activities.isPending || !types.data;
  const slots = planId ? [] : (schedule.data ?? []);
  const warnings = clashWarnings(
    findClashes(
      planSessions({
        days: Array.from({ length: dayCount(first, last) }, (_, n) => addDays(first, n)),
        planned: items,
        activities: planId ? [] : (activities.data ?? []),
        slots,
        templates: templates.data ?? [],
        name: ({ planned: p, slot, template, activity }) =>
          p
            ? plannedName(p, lookup)
            : slot
              ? slot.title || template?.name || slotName(slot, lookup)
              : activity?.title || lookup.types.get(activity?.type ?? "")?.name || "Workout",
      }),
    ),
  );

  function openPlanned(item: PlannedWorkout | null, date = todayIso()) {
    setPlannedModal({ opened: true, planned: item, defaults: { date, plan_id: planId } });
  }

  function openSlot(date: string, slot: ScheduleSlot) {
    const defaults = slotDefaults(slot, date, templates.data ?? [], todayIso());
    setPlannedModal({ opened: true, planned: null, defaults });
  }

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Plan</Title>
          <Group gap="xs">
            {coach.data?.configured && on("coach") && (
              <Button variant="default" leftSection={<IconSparkles size={18} />} onClick={() => setDrafting(true)}>
                Draft
              </Button>
            )}
            <Button leftSection={<IconPlus size={18} />} onClick={() => openPlanned(null)}>
              Plan workout
            </Button>
          </Group>
        </Group>
        <ActivitiesTabs value="/plan" />

        {upcoming && (
          <Card withBorder padding="sm">
            <Group wrap="nowrap" gap="sm">
              <IconFlag size={20} />
              <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                <Text fw={600} truncate>
                  {upcoming.name}
                </Text>
                <Text size="sm" c="dimmed">
                  {formatDayLabel(upcoming.date)}
                  {upcoming.distance_m != null && ` · ${formatDistance(upcoming.distance_m, units.distance, 1)}`}
                </Text>
              </Stack>
              <Anchor component={Link} to="/races" size="sm" fw={600} style={{ flexShrink: 0 }}>
                {formatCountdown(upcoming.days_until)}
              </Anchor>
            </Group>
          </Card>
        )}

        <Group gap="xs" wrap="nowrap">
          <Select
            aria-label="Training plan"
            placeholder="All workouts"
            data={activePlans.map((p) => ({ value: p.id, label: p.name }))}
            value={planId}
            onChange={setPlanId}
            clearable
            disabled={activePlans.length === 0}
            style={{ flex: 1 }}
          />
          <Menu position="bottom-end">
            <Menu.Target>
              <Button variant="default" rightSection={<IconChevronDown size={14} />}>
                Plans
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<IconPlus size={16} />}
                onClick={() => setPlanModal({ opened: true, editing: false })}
              >
                New training plan
              </Menu.Item>
              {plan && (
                <Menu.Item
                  leftSection={<IconPencil size={16} />}
                  onClick={() => setPlanModal({ opened: true, editing: true })}
                >
                  Edit {plan.name}
                </Menu.Item>
              )}
              <Menu.Item leftSection={<IconRepeat size={16} />} component={Link} to="/plan/schedule">
                Weekly schedule
              </Menu.Item>
              <Menu.Item leftSection={<IconFlag size={16} />} component={Link} to="/races">
                Races
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
        {plan && (
          <Text size="sm" c="dimmed">
            {plan.workout_count === 0
              ? "No workouts in this plan yet. Add some with Plan workout."
              : `${plan.workout_count} workouts, ${formatDayLabel(plan.first_date!)} to ${formatDayLabel(plan.last_date!)}`}
            {plan.goal_race && ` · goal: ${plan.goal_race.name}`}
          </Text>
        )}

        {planned.isError && <Alert color="red">{planned.error.message}</Alert>}
        {loading ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : (
          <>
            {weeks.some((w) => w.plannedM > 0 || w.actualM > 0) && (
              <Card withBorder padding="sm">
                <Group justify="space-between" mb="xs">
                  <Text fw={600}>Running distance</Text>
                  <SegmentedControl
                    size="xs"
                    value={view}
                    onChange={setView}
                    data={[
                      { value: "chart", label: "Chart" },
                      { value: "table", label: "Table" },
                    ]}
                  />
                </Group>
                {view === "chart" ? (
                  <Suspense fallback={<Skeleton h={224} />}>
                    <WeeklyVolumeChart weeks={weeks} unit={units.distance} weekStart={units.weekStart} />
                  </Suspense>
                ) : (
                  <VolumeTable weeks={weeks} unit={units.distance} weekStart={units.weekStart} />
                )}
              </Card>
            )}

            {!plan && (
              <Button variant="subtle" onClick={() => setEarlier((n) => n + 4)}>
                Show earlier weeks
              </Button>
            )}
            {weeks.map((week) => {
              const end = addDays(week.start, 6);
              const inWeek = (date: string) => date >= week.start && date <= end;
              return (
                <WeekCard
                  key={week.start}
                  week={week}
                  planned={items.filter((p) => inWeek(p.date))}
                  unplanned={unplanned.filter((a) => inWeek(a.date))}
                  slots={slots}
                  lookup={lookup}
                  warnings={warnings}
                  onOpen={(item) => openPlanned(item)}
                  onOpenSlot={openSlot}
                  onAdd={(date) => openPlanned(null, date)}
                />
              );
            })}
            {!plan && (
              <Button variant="subtle" onClick={() => setLater((n) => n + 4)}>
                Show later weeks
              </Button>
            )}
          </>
        )}
      </Stack>

      <DraftPlanModal opened={drafting} planId={planId} onClose={() => setDrafting(false)} />
      <PlannedFormModal
        opened={plannedModal.opened}
        planned={plannedModal.planned}
        defaults={plannedModal.defaults}
        types={types.data ?? []}
        templates={templates.data ?? []}
        plans={plans.data ?? []}
        onClose={() => setPlannedModal((m) => ({ ...m, opened: false }))}
      />
      <PlanFormModal
        opened={planModal.opened}
        plan={planModal.editing ? (plan ?? null) : null}
        races={races.data ?? []}
        onClose={() => setPlanModal((m) => ({ ...m, opened: false }))}
        onCreated={(created) => setPlanId(created.id)}
      />
    </Container>
  );
}
