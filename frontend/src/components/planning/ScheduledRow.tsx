import { Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconRepeat } from "@tabler/icons-react";
import { Link } from "react-router";
import { todayIso } from "../../lib/dates";
import {
  describeTarget,
  slotName,
  suggestedTemplate,
  type Lookup,
  type ScheduledEntry,
} from "../../lib/planning";
import { formatDistance, type DistanceUnit } from "../../lib/units";
import { ActivityIcon } from "../activities/ActivityIcon";
import { ClashNote } from "./ClashNote";
import { DueAction } from "./DueAction";
import { PlannedStatusBadge } from "./PlannedStatusBadge";

/**
 * A workout suggested by the weekly schedule for ``date``. Today it offers Start (its template,
 * or the next one in its rotation) or Log; once something fulfils it, it shows as done.
 */
export function ScheduledRow({
  entry,
  date,
  lookup,
  unit,
  back,
  warning,
  onOpen,
}: {
  entry: ScheduledEntry;
  date: string;
  lookup: Lookup;
  unit: DistanceUnit;
  back: string;
  /** The clash check's warning for it, if any. */
  warning?: string;
  onOpen: () => void;
}) {
  const { slot, activity } = entry;
  const isToday = date === todayIso();
  // Only today's suggestion is certain: by later days the rotation may have moved on.
  const template = isToday ? suggestedTemplate(slot, [...lookup.templates.values()]) : undefined;
  const name = slot.title || template?.name || slotName(slot, lookup);
  const when = slot.time_of_day === "any" ? null : slot.time_of_day === "morning" ? "AM" : "PM";
  const details = activity
    ? [activity.title, activity.distance_m != null && formatDistance(activity.distance_m, unit, 1)]
    : [when, describeTarget(slot, unit)];

  const body = (
    <Group wrap="nowrap" gap="sm">
      <ActivityIcon type={slot.type} size={18} />
      <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
        <Text size="sm" fw={500} truncate c={activity ? undefined : "dimmed"}>
          {name}
        </Text>
        <Text size="xs" c="dimmed" truncate>
          <IconRepeat size={11} style={{ verticalAlign: "-1px" }} /> Weekly
          {details.filter(Boolean).map((d) => ` · ${d}`)}
        </Text>
        {warning && <ClashNote text={warning} />}
      </Stack>
    </Group>
  );

  return (
    <Group wrap="nowrap" gap="sm" py={6} role="group" aria-label={name}>
      {activity ? (
        <UnstyledButton component={Link} to={`/activities/${activity.id}`} style={{ flex: 1, minWidth: 0 }}>
          {body}
        </UnstyledButton>
      ) : (
        <UnstyledButton onClick={onOpen} style={{ flex: 1, minWidth: 0 }} aria-label={`${name}, from your weekly schedule`}>
          {body}
        </UnstyledButton>
      )}
      {activity ? (
        <PlannedStatusBadge status="completed" />
      ) : (
        isToday && (
          <DueAction type={slot.type} date={date} title={slot.title} template={template} back={back} quiet />
        )
      )}
    </Group>
  );
}
