import { Card, Group, Stack, Text } from "@mantine/core";
import type { Activity } from "../../api/client";
import { useStrengthTrends } from "../../api/insights";
import { describeRecord } from "../../lib/strength";
import type { MassUnit } from "../../lib/units";
import { Trophy } from "../motion/Trophy";

// The one to show when an exercise beat several of its bests.
const ORDER = ["e1rm", "heaviest", "most_reps", "longest_hold"];

/** The bests a workout beat, one line per exercise, with a cup that drops in when there are any. */
export function NewBestsCard({ activity, unit }: { activity: Activity; unit: MassUnit }) {
  const day = { start: activity.date, end: activity.date };
  const records = useStrengthTrends(day).data?.records.filter((r) => r.activity_id === activity.id);
  if (!records?.length) return null;
  const byExercise = new Map<string, (typeof records)[number]>();
  for (const record of [...records].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))) {
    if (!byExercise.has(record.exercise_id)) byExercise.set(record.exercise_id, record);
  }
  const shown = [...byExercise.values()];
  return (
    <Card withBorder padding="sm">
      <Group gap="sm" wrap="nowrap" align="flex-start">
        <Trophy size={32} />
        <Stack gap={2} style={{ minWidth: 0 }}>
          <Text fw={600}>{shown.length === 1 ? "A new best" : `New bests in ${shown.length} exercises`}</Text>
          {shown.map((record) => (
            <Text key={`${record.exercise_id}-${record.kind}`} size="sm">
              {record.exercise}: {describeRecord(record, unit)}
            </Text>
          ))}
        </Stack>
      </Group>
    </Card>
  );
}
