import {
  ActionIcon,
  Alert,
  Anchor,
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
import { IconChevronLeft, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import { useActivityTypes } from "../api/activities";
import type { ScheduleSlot } from "../api/client";
import { useSchedule } from "../api/planning";
import { useTemplates } from "../api/strength";
import { ActivityIcon } from "../components/activities/ActivityIcon";
import { SlotFormModal } from "../components/planning/SlotFormModal";
import { useUnits } from "../hooks/useUnits";
import { weekdayName } from "../lib/dates";
import { describeTarget, slotName, type Lookup } from "../lib/planning";

/** The usual week: what you do on each weekday, suggested on days the plan leaves open. */
export function SchedulePage() {
  const units = useUnits();
  const schedule = useSchedule();
  const types = useActivityTypes();
  const templates = useTemplates();
  const [modal, setModal] = useState<{ opened: boolean; slot: ScheduleSlot | null; weekday: number }>({
    opened: false,
    slot: null,
    weekday: 0,
  });
  const lookup: Lookup = {
    types: new Map(types.data?.map((t) => [t.key, t])),
    templates: new Map(templates.data?.map((t) => [t.id, t])),
  };
  // Weekdays are numbered from Monday; show them from the profile's first day of the week.
  const order = units.weekStart === "sunday" ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
  const slots = schedule.data ?? [];

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Anchor component={Link} to="/plan" size="sm">
          <Group gap={4}>
            <IconChevronLeft size={14} />
            Plan
          </Group>
        </Anchor>
        <Title order={2}>Weekly schedule</Title>
        <Text size="sm" c="dimmed">
          Your usual week. On days without a planned workout of the same kind, these show up in your
          plan and on Home, with the next template of each rotation.
        </Text>
        {schedule.isError && <Alert color="red">{schedule.error.message}</Alert>}
        {schedule.isPending || !types.data ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : (
          <Card withBorder padding="sm">
            {order.map((weekday, index) => {
              const daySlots = slots.filter((s) => s.weekday === weekday);
              return (
                <div key={weekday}>
                  {index > 0 && <Divider />}
                  <Group wrap="nowrap" align="flex-start" gap="sm" py={2}>
                    <Text size="sm" fw={500} w={92} pt={6} style={{ flexShrink: 0 }}>
                      {weekdayName(weekday)}
                    </Text>
                    <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                      {daySlots.map((slot) => {
                        const when =
                          slot.time_of_day === "any" ? null : slot.time_of_day === "morning" ? "Morning" : "Evening";
                        const details = [when, describeTarget(slot, units.distance)].filter(Boolean);
                        return (
                          <UnstyledButton
                            key={slot.id}
                            py={6}
                            onClick={() => setModal({ opened: true, slot, weekday })}
                          >
                            <Group wrap="nowrap" gap="sm">
                              <ActivityIcon type={slot.type} size={18} />
                              <Stack gap={0} style={{ minWidth: 0 }}>
                                <Text size="sm" fw={500} truncate>
                                  {slotName(slot, lookup)}
                                </Text>
                                {details.length > 0 && (
                                  <Text size="xs" c="dimmed">
                                    {details.join(" · ")}
                                  </Text>
                                )}
                              </Stack>
                            </Group>
                          </UnstyledButton>
                        );
                      })}
                      {daySlots.length === 0 && (
                        <Text size="sm" c="dimmed" py={6}>
                          Rest
                        </Text>
                      )}
                    </Stack>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      mt={4}
                      aria-label={`Add to ${weekdayName(weekday)}`}
                      onClick={() => setModal({ opened: true, slot: null, weekday })}
                    >
                      <IconPlus size={16} />
                    </ActionIcon>
                  </Group>
                </div>
              );
            })}
          </Card>
        )}
      </Stack>
      <SlotFormModal
        opened={modal.opened}
        slot={modal.slot}
        weekday={modal.weekday}
        types={types.data ?? []}
        templates={templates.data ?? []}
        onClose={() => setModal((m) => ({ ...m, opened: false }))}
      />
    </Container>
  );
}
