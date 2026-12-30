import { Alert, Badge, Card, Center, Container, Loader, Stack, Table, Text, Title } from "@mantine/core";
import { useParams } from "react-router";
import type { BlockWeek } from "../api/client";
import { useRaceBlock, useRaces } from "../api/planning";
import { BackLink } from "../components/BackLink";
import { useUnits } from "../hooks/useUnits";
import { addDays, formatDayLabel, formatWeekRange, todayIso } from "../lib/dates";
import { formatCountdown } from "../lib/planning";
import { taperText, weekNumber } from "../lib/raceBlock";
import { formatDistance, formatHoursMinutes, type DistanceUnit } from "../lib/units";

/** The week's longest run so far, and the longest still planned in it. */
function LongRun({ week, unit, ahead }: { week: BlockWeek; unit: DistanceUnit; ahead: boolean }) {
  const done = week.long_run_m != null || week.long_run_s != null;
  const planned = ahead
    ? [
        week.planned_long_run_m != null && formatDistance(week.planned_long_run_m, unit, 0),
        week.planned_long_run_s != null && formatHoursMinutes(week.planned_long_run_s),
      ].filter(Boolean)
    : [];
  if (!done && planned.length === 0) return <Text size="sm" c="dimmed">—</Text>;
  return (
    <Stack gap={0}>
      {done && (
        <Text size="sm" style={{ whiteSpace: "nowrap" }}>
          {week.long_run_m ? formatDistance(week.long_run_m, unit, 1) : "—"}
        </Text>
      )}
      {done && week.long_run_s != null && (
        <Text size="xs" c="dimmed">
          {formatHoursMinutes(week.long_run_s)}
        </Text>
      )}
      {planned.length > 0 && (
        <Text size={done ? "xs" : "sm"} c="dimmed" fs="italic">
          {planned.join(", ")} planned
        </Text>
      )}
    </Stack>
  );
}

/**
 * A race's build-up week by week: the long run, time on feet, climb and back-to-back days, with
 * what's planned for the weeks to come and the countdown to the taper.
 */
export function RaceBlockPage() {
  const { raceId = "" } = useParams();
  const units = useUnits();
  const races = useRaces();
  const block = useRaceBlock(raceId);
  const race = races.data?.find((r) => r.id === raceId);
  const today = todayIso();

  if (block.isError) {
    return (
      <Container size="sm" p={0}>
        <Stack>
          <BackLink to="/races" label="Races" />
          <Alert color="red">{block.error.message}</Alert>
        </Stack>
      </Container>
    );
  }
  if (!block.data || !race) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const data = block.data;
  const current = weekNumber(data, today);

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/races" label="Races" />
        <div>
          <Title order={2}>{race.name}</Title>
          <Text c="dimmed">
            {[
              formatDayLabel(race.date, today),
              race.distance_m != null && formatDistance(race.distance_m, units.distance, 1),
              race.days_until >= 0 && formatCountdown(race.days_until),
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </div>
        <Card withBorder padding="sm">
          <Text fw={600}>
            {current ? `Week ${current} of ${data.weeks.length}` : `${data.weeks.length}-week build-up`}
          </Text>
          <Text size="sm">{taperText(data, today)}</Text>
        </Card>
        <Card withBorder padding={0}>
          <Table.ScrollContainer minWidth={340}>
            <Table verticalSpacing={6} horizontalSpacing="xs" fz="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Week</Table.Th>
                  <Table.Th>Long run</Table.Th>
                  <Table.Th>On feet</Table.Th>
                  <Table.Th>Climb</Table.Th>
                  <Table.Th title="Back-to-back days, an hour or more on your feet each">B2B</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {data.weeks.map((week, index) => {
                  const isCurrent = index + 1 === current;
                  const ahead = addDays(week.week_start, 6) >= today;
                  const future = week.week_start > today;
                  return (
                    <Table.Tr
                      key={week.week_start}
                      aria-current={isCurrent ? "date" : undefined}
                      bg={isCurrent ? "var(--mantine-primary-color-light)" : undefined}
                    >
                      <Table.Td>
                        <Text size="sm" fw={isCurrent ? 700 : 500}>
                          {index + 1}
                        </Text>
                        <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                          {formatWeekRange(week.week_start)}
                        </Text>
                        {week.taper && (
                          <Badge size="xs" variant="light" color="grape">
                            Taper
                          </Badge>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <LongRun week={week} unit={units.distance} ahead={ahead} />
                      </Table.Td>
                      <Table.Td style={{ whiteSpace: "nowrap" }}>{future ? "" : formatHoursMinutes(week.time_on_feet_s)}</Table.Td>
                      <Table.Td style={{ whiteSpace: "nowrap" }}>{future ? "" : `${Math.round(week.climb_m)} m`}</Table.Td>
                      <Table.Td>{future ? "" : week.back_to_backs}</Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Card>
        <Text size="xs" c="dimmed">
          Time on feet counts runs, hikes and walks. A back-to-back is two days in a row with an hour or more on
          your feet each.
        </Text>
      </Stack>
    </Container>
  );
}
