import { Group, Stack, Text, UnstyledButton } from "@mantine/core";
import type { PlannedWorkout } from "../../api/client";
import { todayIso } from "../../lib/dates";
import { describeTarget, plannedName, type Lookup } from "../../lib/planning";
import type { DistanceUnit } from "../../lib/units";
import { ActivityIcon } from "../activities/ActivityIcon";
import { ClashNote } from "./ClashNote";
import { DueAction } from "./DueAction";
import { PlannedStatusBadge } from "./PlannedStatusBadge";

/** A planned workout: what it is, its targets, and its status or the action that's due. */
export function PlannedRow({
  planned,
  lookup,
  unit,
  back,
  warning,
  onOpen,
}: {
  planned: PlannedWorkout;
  lookup: Lookup;
  unit: DistanceUnit;
  /** Where "Log" returns to after saving. */
  back: string;
  /** The clash check's warning for it, if any. */
  warning?: string;
  onOpen: () => void;
}) {
  const target = describeTarget(planned, unit);
  const when = planned.time_of_day === "any" ? null : planned.time_of_day === "morning" ? "AM" : "PM";
  const due =
    (planned.status === "planned" && planned.date === todayIso()) || planned.status === "missed";
  const name = plannedName(planned, lookup);
  return (
    // A group, so a screen reader announces which workout its buttons belong to.
    <Group wrap="nowrap" gap="sm" py={6} role="group" aria-label={name}>
      <UnstyledButton onClick={onOpen} style={{ flex: 1, minWidth: 0 }}>
        <Group wrap="nowrap" gap="sm">
          <ActivityIcon type={planned.type} size={18} />
          <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
            <Text
              size="sm"
              fw={500}
              truncate
              td={planned.status === "skipped" ? "line-through" : undefined}
            >
              {name}
            </Text>
            {(target || when || planned.tags.length > 0) && (
              <Text size="xs" c="dimmed" truncate>
                {[when, target, ...planned.tags].filter(Boolean).join(" · ")}
              </Text>
            )}
            {warning && <ClashNote text={warning} />}
          </Stack>
        </Group>
      </UnstyledButton>
      {due && (
        <DueAction
          type={planned.type}
          date={planned.date}
          title={planned.title}
          template={planned.template_id ? lookup.templates.get(planned.template_id) : undefined}
          back={back}
          quiet={planned.status === "missed"}
        />
      )}
      {planned.status !== "planned" && <PlannedStatusBadge status={planned.status} />}
    </Group>
  );
}
