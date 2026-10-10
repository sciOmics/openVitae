import {
  Alert,
  Card,
  Center,
  Container,
  Loader,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { Link } from "react-router";
import { useActivityTypes } from "../api/activities";
import { useRecords } from "../api/recordings";
import { useUnits } from "../hooks/useUnits";
import { formatDayLabel } from "../lib/dates";
import { formatDuration, formatPace } from "../lib/units";

/** Your fastest runs over each standard distance, worked out from recorded samples. */
export function RecordsPage() {
  const records = useRecords();
  const types = useActivityTypes();
  const units = useUnits();
  const typeNames = new Map(types.data?.map((t) => [t.key, t.name]));

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>Running records</Title>
        <Text size="sm" c="dimmed">
          The fastest stretch over each distance within your runs, from their recordings (a 5 km
          record can come from the middle of a longer run). Time stopped along the way counts.
        </Text>
        {records.isError && <Alert color="red">{records.error.message}</Alert>}
        {records.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {records.data?.length === 0 && (
          <Text c="dimmed" ta="center" py="xl">
            No records yet: import or sync a run with a recording.
          </Text>
        )}
        {records.data?.map((distance) => (
          <Card key={distance.distance_m} withBorder padding="sm">
            <Text fw={600} mb={4}>
              {distance.label}
            </Text>
            <Table verticalSpacing={6} fz="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
              <Table.Tbody>
                {distance.efforts.map((effort, index) => (
                  <Table.Tr key={effort.activity_id}>
                    <Table.Td w={28} c="dimmed">
                      {index + 1}
                    </Table.Td>
                    <Table.Td>
                      <UnstyledButton component={Link} to={`/activities/${effort.activity_id}`}>
                        <Text size="sm" fw={index === 0 ? 600 : undefined}>
                          {formatDuration(effort.seconds)}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {[formatDayLabel(effort.date), effort.title || typeNames.get(effort.type)]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                      </UnstyledButton>
                    </Table.Td>
                    <Table.Td ta="right" c="dimmed">
                      {formatPace((effort.seconds / distance.distance_m) * 1000, units.distance)}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Card>
        ))}
      </Stack>
    </Container>
  );
}
