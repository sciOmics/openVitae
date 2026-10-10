import { Badge, Group, Stack, Text, ThemeIcon, UnstyledButton } from "@mantine/core";
import { Link } from "react-router";
import type { Activity, ActivityType } from "../../api/client";
import { ActivityIcon } from "./ActivityIcon";
import { formatDayLabel } from "../../lib/dates";
import { formatDistance, formatDuration, formatPace, type DistanceUnit } from "../../lib/units";

/** One activity in a list: icon, name, date, and its key numbers. Opens the activity on tap. */
export function ActivityRow({
  activity,
  type,
  distanceUnit,
}: {
  activity: Activity;
  type: ActivityType | undefined;
  distanceUnit: DistanceUnit;
}) {
  const facts = [
    activity.duration_s != null && formatDuration(activity.duration_s),
    activity.distance_m != null && formatDistance(activity.distance_m, distanceUnit),
    activity.pace_s_per_km != null && formatPace(activity.pace_s_per_km, distanceUnit),
    activity.set_count > 0 && `${activity.set_count} ${activity.set_count === 1 ? "set" : "sets"}`,
  ].filter(Boolean);
  const when = [formatDayLabel(activity.date), activity.start_time?.slice(0, 5)]
    .filter(Boolean)
    .join(" · ");

  return (
    <UnstyledButton component={Link} to={`/activities/${activity.id}`} display="block" py="xs">
      <Group wrap="nowrap" gap="sm" align="flex-start">
        <ThemeIcon variant="light" size="lg" radius="md">
          <ActivityIcon type={activity.type} />
        </ThemeIcon>
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Text fw={500} truncate>
              {activity.title || type?.name || activity.type}
            </Text>
            {activity.rpe != null && (
              <Badge variant="light" color="gray" style={{ flexShrink: 0 }}>
                RPE {activity.rpe}
              </Badge>
            )}
          </Group>
          <Text size="sm" c="dimmed">
            {when}
          </Text>
          {facts.length > 0 && <Text size="sm">{facts.join(" · ")}</Text>}
        </Stack>
      </Group>
    </UnstyledButton>
  );
}
