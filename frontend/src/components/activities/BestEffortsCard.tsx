import { Anchor, Badge, Card, Group, Table, Text } from "@mantine/core";
import { Link } from "react-router";
import { useBestEfforts } from "../../api/recordings";
import { rankLabel } from "../../lib/records";
import { Trophy } from "../motion/Trophy";
import { formatDuration, formatPace, type DistanceUnit } from "../../lib/units";

/** The fastest 400 m, 1 km, mile, 5 km… within this activity, and how each ranks. */
export function BestEffortsCard({ activityId, unit }: { activityId: string; unit: DistanceUnit }) {
  const efforts = useBestEfforts(activityId);
  if (!efforts.data?.length) return null;
  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" mb={4}>
        <Group gap="xs">
          {efforts.data.some((effort) => effort.rank === 1) && <Trophy size={24} />}
          <Text fw={600}>Best efforts</Text>
        </Group>
        <Anchor component={Link} to="/records" size="sm">
          All records
        </Anchor>
      </Group>
      <Table verticalSpacing={6} fz="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
        <Table.Tbody>
          {efforts.data.map((effort) => {
            const label = rankLabel(effort.rank);
            return (
              <Table.Tr key={effort.distance_m}>
                <Table.Td>{effort.label}</Table.Td>
                <Table.Td ta="right">{formatDuration(effort.seconds)}</Table.Td>
                <Table.Td ta="right" c="dimmed">
                  {formatPace((effort.seconds / effort.distance_m) * 1000, unit)}
                </Table.Td>
                <Table.Td ta="right" w={110}>
                  {label && effort.rank! <= 3 && (
                    <Badge size="sm" variant="light" color={effort.rank === 1 ? "primary" : "gray"}>
                      {label}
                    </Badge>
                  )}
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Card>
  );
}
