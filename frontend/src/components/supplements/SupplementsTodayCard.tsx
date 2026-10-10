import { ActionIcon, Anchor, Card, Group, Loader, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { Link } from "react-router";
import { useSupplementDay, useTakeSupplement, useUndoIntake } from "../../api/supplements";
import type { SupplementDay } from "../../api/client";
import { formatDose, scheduleLabel } from "../../lib/supplements";

type Item = SupplementDay["items"][number];

function SupplementRow({ item }: { item: Item }) {
  const take = useTakeSupplement();
  const undo = useUndoIntake();
  const { supplement, intakes } = item;
  const taken = intakes.length > 0;
  const busy = take.isPending || undo.isPending;

  function toggle() {
    if (busy) return;
    // Tapping a taken supplement undoes the most recent intake today.
    if (taken) undo.mutate(intakes[intakes.length - 1].id);
    else take.mutate(supplement.id);
  }

  const details = [
    formatDose(supplement.dose, supplement.unit),
    supplement.schedule !== "daily" && scheduleLabel(supplement.schedule),
    supplement.streak_days ? `${supplement.streak_days}-day streak` : null,
    intakes.length > 1 && `taken ${intakes.length}× today`,
  ].filter(Boolean);

  return (
    <UnstyledButton
      onClick={toggle}
      display="block"
      py={6}
      aria-pressed={taken}
      aria-label={`${supplement.name}: ${taken ? "taken today, tap to undo" : "tap to log"}`}
    >
      <Group wrap="nowrap" gap="sm">
        <ActionIcon
          component="span"
          size={36}
          radius="xl"
          color="teal"
          variant={taken ? "filled" : "default"}
          loading={busy}
          aria-hidden
        >
          {/* Faint until taken, so an open item doesn't read as done. */}
          <IconCheck size={20} opacity={taken ? 1 : 0.3} />
        </ActionIcon>
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text fw={500} truncate>
            {supplement.name}
          </Text>
          <Text size="xs" c="dimmed">
            {details.join(" · ")}
          </Text>
        </Stack>
      </Group>
    </UnstyledButton>
  );
}

/** Today's supplements as a checklist: one tap logs the usual dose. */
export function SupplementsTodayCard() {
  const day = useSupplementDay();

  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" mb={4}>
        <Text fw={600}>Supplements today</Text>
        <Anchor component={Link} to="/supplements" size="sm">
          Manage
        </Anchor>
      </Group>
      {day.isPending && <Loader size="sm" />}
      {day.data && day.data.items.length === 0 && (
        <Text size="sm" c="dimmed" py={4}>
          Track creatine, protein shakes and anything else you take.{" "}
          <Anchor component={Link} to="/supplements">
            Add a supplement
          </Anchor>
        </Text>
      )}
      {day.data?.items.map((item) => (
        <SupplementRow key={item.supplement.id} item={item} />
      ))}
    </Card>
  );
}
