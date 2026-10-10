import {
  Alert,
  Badge,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Progress,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { useActivityTypes } from "../api/activities";
import type { Gear } from "../api/client";
import { useGear } from "../api/gear";
import { GearFormModal } from "../components/gear/GearFormModal";
import { useUnits } from "../hooks/useUnits";
import { formatDayLabel } from "../lib/dates";
import { formatDistance, type DistanceUnit } from "../lib/units";

function wearColor(fraction: number): string {
  if (fraction >= 1) return "red";
  if (fraction >= 0.8) return "yellow";
  return "teal";
}

function GearCard({
  gear,
  unit,
  typeNames,
  onOpen,
}: {
  gear: Gear;
  unit: DistanceUnit;
  typeNames: Map<string, string>;
  onOpen: () => void;
}) {
  const fraction = gear.retire_at_m ? gear.distance_m / gear.retire_at_m : null;
  const subtitle = [gear.brand, gear.model].filter(Boolean).join(" ");

  return (
    <UnstyledButton onClick={onOpen}>
      <Card withBorder padding="md">
        <Stack gap={6}>
          <Group justify="space-between" wrap="nowrap" align="flex-start">
            <div>
              <Text fw={600}>{gear.name}</Text>
              {subtitle && (
                <Text size="sm" c="dimmed">
                  {subtitle}
                </Text>
              )}
            </div>
            {gear.retired_on ? (
              <Badge color="gray" variant="light">
                Retired
              </Badge>
            ) : (
              gear.default_for.length > 0 && (
                <Badge variant="light">
                  Default: {gear.default_for.map((key) => typeNames.get(key) ?? key).join(", ")}
                </Badge>
              )
            )}
          </Group>
          <Text size="sm">
            <Text span fw={600}>
              {formatDistance(gear.distance_m, unit, 1)}
            </Text>
            {gear.retire_at_m != null && ` of ${formatDistance(gear.retire_at_m, unit, 0)}`}
          </Text>
          {fraction !== null && !gear.retired_on && (
            <Progress
              value={Math.min(100, fraction * 100)}
              color={wearColor(fraction)}
              aria-label={`${Math.round(fraction * 100)}% of planned life used`}
            />
          )}
          <Text size="xs" c="dimmed">
            {gear.activity_count} {gear.activity_count === 1 ? "activity" : "activities"}
            {gear.last_used_on && ` · last used ${formatDayLabel(gear.last_used_on)}`}
          </Text>
        </Stack>
      </Card>
    </UnstyledButton>
  );
}

export function GearPage() {
  const gear = useGear();
  const types = useActivityTypes();
  const units = useUnits();
  // undefined: closed; null: adding; a Gear: editing it.
  const [editing, setEditing] = useState<Gear | null | undefined>(undefined);
  const typeNames = new Map(types.data?.map((t) => [t.key, t.name]));

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Gear</Title>
          <Button leftSection={<IconPlus size={18} />} onClick={() => setEditing(null)}>
            Add gear
          </Button>
        </Group>
        {gear.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {gear.isError && <Alert color="red">{gear.error.message}</Alert>}
        {gear.data?.length === 0 && (
          <Text c="dimmed" ta="center" py="xl">
            Add your running shoes to track how far they've gone.
          </Text>
        )}
        {gear.data?.map((item) => (
          <GearCard
            key={item.id}
            gear={item}
            unit={units.distance}
            typeNames={typeNames}
            onOpen={() => setEditing(item)}
          />
        ))}
      </Stack>
      <GearFormModal
        opened={editing !== undefined}
        gear={editing ?? null}
        allGear={gear.data ?? []}
        types={types.data ?? []}
        unit={units.distance}
        onClose={() => setEditing(undefined)}
      />
    </Container>
  );
}
