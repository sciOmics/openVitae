import { Anchor, Card, Divider, Group, Stack, Text } from "@mantine/core";
import { IconFlag } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import { useActivities, useActivityTypes } from "../../api/activities";
import type { PlannedWorkout, ScheduleSlot } from "../../api/client";
import { usePlannedWorkouts, usePlans, useRaces, useSchedule } from "../../api/planning";
import { useTemplates } from "../../api/strength";
import { useUnits } from "../../hooks/useUnits";
import { addDays, formatDayLabel, todayIso } from "../../lib/dates";
import {
  formatCountdown,
  nextRace,
  plannedName,
  scheduledFor,
  slotDefaults,
  type Lookup,
} from "../../lib/planning";
import { formatDistance } from "../../lib/units";
import { PlannedFormModal } from "./PlannedFormModal";
import { PlannedRow } from "./PlannedRow";
import { ScheduledRow } from "./ScheduledRow";
import { useFeatures } from "../../lib/features";

/**
 * Today's planned and scheduled workouts, ready to start or log, and the countdown to the next
 * race. Hidden until something is planned or scheduled, or a race is coming up.
 */
export function TodayCard() {
  const units = useUnits();
  const today = todayIso();
  const week = usePlannedWorkouts({ start: today, end: addDays(today, 6) });
  const races = useRaces();
  const types = useActivityTypes();
  const templates = useTemplates();
  const plans = usePlans();
  const schedule = useSchedule();
  const logged = useActivities({ start: today, end: today });
  const [modal, setModal] = useState<{
    opened: boolean;
    planned: PlannedWorkout | null;
    slot: ScheduleSlot | null;
  }>({ opened: false, planned: null, slot: null });

  const lookup: Lookup = {
    types: new Map(types.data?.map((t) => [t.key, t])),
    templates: new Map(templates.data?.map((t) => [t.id, t])),
  };
  const { on } = useFeatures();
  // A hidden plan leaves only the race; hidden races, only the plan.
  const planned = on("plan") ? (week.data ?? []) : [];
  const slots = on("plan") ? (schedule.data ?? []) : [];
  const todays = planned.filter((p) => p.date === today);
  const linked = new Set(todays.map((p) => p.activity?.id));
  const unplanned = (logged.data ?? []).filter((a) => !linked.has(a.id));
  const scheduled = scheduledFor(today, slots, todays, unplanned);
  const next = planned.find((p) => p.date > today && p.status === "planned");
  const race = races.data && on("races") ? nextRace(races.data) : undefined;
  if (planned.length === 0 && slots.length === 0 && !race) return null;

  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" mb={4}>
        <Text fw={600}>Today</Text>
        <Anchor component={Link} to="/plan" size="sm">
          Plan
        </Anchor>
      </Group>
      {todays.length + scheduled.length > 0 ? (
        <Stack gap={0}>
          {todays.map((p, index) => (
            <div key={p.id}>
              {index > 0 && <Divider />}
              <PlannedRow
                planned={p}
                lookup={lookup}
                unit={units.distance}
                back="/"
                onOpen={() => setModal({ opened: true, planned: p, slot: null })}
              />
            </div>
          ))}
          {scheduled.map((entry, index) => (
            <div key={entry.slot.id}>
              {todays.length + index > 0 && <Divider />}
              <ScheduledRow
                entry={entry}
                date={today}
                lookup={lookup}
                unit={units.distance}
                back="/"
                onOpen={() => setModal({ opened: true, planned: null, slot: entry.slot })}
              />
            </div>
          ))}
        </Stack>
      ) : (
        <Text size="sm" c="dimmed" py={4}>
          {planned.length > 0 ? "Nothing planned today." : "No workouts planned this week."}
          {next && ` Next: ${plannedName(next, lookup)}, ${formatDayLabel(next.date)}.`}
        </Text>
      )}
      {race && (
        <>
          <Divider my={4} />
          <Group wrap="nowrap" gap="sm" py={4}>
            <IconFlag size={18} />
            <Text size="sm" style={{ flex: 1, minWidth: 0 }} truncate>
              {race.name}
              {race.distance_m != null && ` · ${formatDistance(race.distance_m, units.distance, 1)}`}
            </Text>
            <Anchor component={Link} to="/races" size="sm" fw={600} style={{ flexShrink: 0 }}>
              {formatCountdown(race.days_until)}
            </Anchor>
          </Group>
        </>
      )}
      <PlannedFormModal
        opened={modal.opened}
        planned={modal.planned}
        defaults={
          modal.slot
            ? slotDefaults(modal.slot, today, templates.data ?? [], today)
            : { date: today, plan_id: null }
        }
        types={types.data ?? []}
        templates={templates.data ?? []}
        plans={plans.data ?? []}
        onClose={() => setModal((m) => ({ ...m, opened: false }))}
      />
    </Card>
  );
}
