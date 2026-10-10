import {
  Alert,
  Button,
  Card,
  Center,
  Chip,
  Container,
  Divider,
  Group,
  Loader,
  ScrollArea,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconPlus, IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import { useActivities, useActivityTypes } from "../api/activities";
import type { Activity } from "../api/client";
import { ActivitiesTabs } from "../components/activities/ActivitiesTabs";
import { ActivityRow } from "../components/activities/ActivityRow";
import { ImportFilesModal } from "../components/activities/ImportFilesModal";
import { useUnits } from "../hooks/useUnits";
import { CATEGORY_LABELS, type Category } from "../lib/activityTypes";
import { formatWeekLabel, weekStartOf, type WeekStart } from "../lib/dates";
import { formatDistance, formatHoursMinutes } from "../lib/units";

type Week = { start: string; activities: Activity[]; distanceM: number; durationS: number };

function groupByWeek(activities: Activity[], weekStart: WeekStart): Week[] {
  const weeks = new Map<string, Week>();
  for (const activity of activities) {
    const start = weekStartOf(activity.date, weekStart);
    const week = weeks.get(start) ?? { start, activities: [], distanceM: 0, durationS: 0 };
    week.activities.push(activity);
    week.distanceM += activity.distance_m ?? 0;
    week.durationS += activity.duration_s ?? 0;
    weeks.set(start, week);
  }
  return [...weeks.values()]; // activities arrive newest first, so weeks do too
}

export function ActivitiesPage() {
  const units = useUnits();
  const activities = useActivities();
  const types = useActivityTypes();
  const [category, setCategory] = useState<Category | "all">("all");
  const [importing, setImporting] = useState(false);

  const typeByKey = new Map(types.data?.map((t) => [t.key, t]));
  const visible = (activities.data ?? []).filter(
    (a) => category === "all" || typeByKey.get(a.type)?.category === category,
  );
  const weeks = groupByWeek(visible, units.weekStart);

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Activities</Title>
          <Group gap="xs">
            <Button
              variant="default"
              leftSection={<IconUpload size={18} />}
              onClick={() => setImporting(true)}
            >
              Import
            </Button>
            <Button component={Link} to="/activities/new" leftSection={<IconPlus size={18} />}>
              Log activity
            </Button>
          </Group>
        </Group>
        <ActivitiesTabs value="/activities" />

        <ScrollArea type="never">
          <Chip.Group value={category} onChange={(value) => setCategory(value as Category | "all")}>
            <Group gap="xs" wrap="nowrap">
              <Chip value="all" size="sm">
                All
              </Chip>
              {(Object.keys(CATEGORY_LABELS) as Category[]).map((key) => (
                <Chip key={key} value={key} size="sm">
                  {CATEGORY_LABELS[key]}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
        </ScrollArea>

        {activities.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {activities.isError && <Alert color="red">{activities.error.message}</Alert>}
        {activities.isSuccess && visible.length === 0 && (
          <Text c="dimmed" ta="center" py="xl">
            {category === "all" ? "No activities yet." : "No activities of this kind yet."}
          </Text>
        )}

        {weeks.map((week) => (
          <Card key={week.start} withBorder padding="sm">
            <Group justify="space-between" mb={4}>
              <Text fw={600}>{formatWeekLabel(week.start, units.weekStart)}</Text>
              <Text size="sm" c="dimmed">
                {[
                  `${week.activities.length} ${week.activities.length === 1 ? "activity" : "activities"}`,
                  week.distanceM > 0 && formatDistance(week.distanceM, units.distance, 1),
                  week.durationS > 0 && formatHoursMinutes(week.durationS),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </Group>
            <Stack gap={0}>
              {week.activities.map((activity, index) => (
                <div key={activity.id}>
                  {index > 0 && <Divider />}
                  <ActivityRow
                    activity={activity}
                    type={typeByKey.get(activity.type)}
                    distanceUnit={units.distance}
                  />
                </div>
              ))}
            </Stack>
          </Card>
        ))}
      </Stack>
      <ImportFilesModal opened={importing} onClose={() => setImporting(false)} />
    </Container>
  );
}
