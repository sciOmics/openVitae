import {
  Alert,
  Badge,
  Button,
  Card,
  Center,
  Container,
  Divider,
  Group,
  Loader,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconFlag, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { Race } from "../api/client";
import { useRaces } from "../api/planning";
import { RaceFormModal } from "../components/planning/RaceFormModal";
import { useUnits } from "../hooks/useUnits";
import { formatDayLabel } from "../lib/dates";
import { formatCountdown, RACE_KINDS, RACE_STATUSES } from "../lib/planning";
import { formatDistance, formatDuration, type DistanceUnit } from "../lib/units";

function RaceRow({ race, unit, onOpen }: { race: Race; unit: DistanceUnit; onOpen: () => void }) {
  const status = RACE_STATUSES.find((s) => s.value === race.status)!;
  const kind = RACE_KINDS.find((k) => k.value === race.kind)?.label;
  const facts = [
    race.distance_m != null && formatDistance(race.distance_m, unit, 1),
    kind,
    race.location,
  ].filter(Boolean);
  const times = [
    race.result_time_s != null && `Finished in ${formatDuration(race.result_time_s)}`,
    race.goal_time_s != null && `goal ${formatDuration(race.goal_time_s)}`,
  ].filter(Boolean);
  return (
    <UnstyledButton onClick={onOpen} display="block" py="xs" style={{ width: "100%" }}>
      <Group wrap="nowrap" align="flex-start" gap="sm">
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Text fw={500} truncate>
            {race.name}
          </Text>
          <Text size="sm" c="dimmed">
            {[formatDayLabel(race.date), ...facts].join(" · ")}
          </Text>
          {times.length > 0 && <Text size="sm">{times.join(", ")}</Text>}
        </Stack>
        <Stack gap={4} align="flex-end" style={{ flexShrink: 0 }}>
          <Badge variant="light" color={status.color}>
            {status.label}
          </Badge>
          {race.days_until >= 0 && (
            <Text size="sm" fw={600}>
              {formatCountdown(race.days_until)}
            </Text>
          )}
        </Stack>
      </Group>
    </UnstyledButton>
  );
}

function RaceList({
  title,
  races,
  unit,
  onOpen,
}: {
  title: string;
  races: Race[];
  unit: DistanceUnit;
  onOpen: (race: Race) => void;
}) {
  if (races.length === 0) return null;
  return (
    <Card withBorder padding="sm">
      <Text fw={600} mb={4}>
        {title}
      </Text>
      {races.map((race, index) => (
        <div key={race.id}>
          {index > 0 && <Divider />}
          <RaceRow race={race} unit={unit} onOpen={() => onOpen(race)} />
        </div>
      ))}
    </Card>
  );
}

/** Races you're considering, entered, or have run, with countdowns and results. */
export function RacesPage() {
  const units = useUnits();
  const races = useRaces();
  const [modal, setModal] = useState<{ opened: boolean; race: Race | null }>({
    opened: false,
    race: null,
  });
  const all = races.data ?? [];
  const upcoming = all.filter((r) => r.days_until >= 0);
  // Most recent first.
  const past = all.filter((r) => r.days_until < 0).reverse();

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Races</Title>
          <Button leftSection={<IconPlus size={18} />} onClick={() => setModal({ opened: true, race: null })}>
            Add race
          </Button>
        </Group>
        {races.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {races.isError && <Alert color="red">{races.error.message}</Alert>}
        {races.isSuccess && all.length === 0 && (
          <Stack align="center" gap="xs" py="xl">
            <IconFlag size={32} stroke={1.5} />
            <Text c="dimmed" ta="center">
              No races yet. Add the ones you're considering or have entered, and past results.
            </Text>
          </Stack>
        )}
        <RaceList
          title="Upcoming"
          races={upcoming}
          unit={units.distance}
          onOpen={(race) => setModal({ opened: true, race })}
        />
        <RaceList
          title="Past"
          races={past}
          unit={units.distance}
          onOpen={(race) => setModal({ opened: true, race })}
        />
      </Stack>
      <RaceFormModal
        opened={modal.opened}
        race={modal.race}
        onClose={() => setModal((m) => ({ ...m, opened: false }))}
      />
    </Container>
  );
}
