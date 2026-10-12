import { ActionIcon, Alert, Anchor, Card, Group, Loader, Stack, Text, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconBarcode, IconCheck } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  useSupplementBarcode,
  useSupplementDay,
  useTakeSupplement,
  useUndoIntake,
} from "../../api/supplements";
import type { SupplementDay, SupplementInput } from "../../api/client";
import { canScan } from "../../lib/barcode";
import { formatDose, scheduleLabel } from "../../lib/supplements";
import { useToday } from "../../lib/useToday";
import { BarcodeScanner } from "../food/BarcodeScanner";
import { SupplementFormModal } from "./SupplementFormModal";

type Item = SupplementDay["items"][number];

function SupplementRow({ item, date }: { item: Item; date: string }) {
  const take = useTakeSupplement();
  const undo = useUndoIntake();
  const { supplement, intakes } = item;
  const taken = intakes.length > 0;
  const busy = take.isPending || undo.isPending;

  function toggle() {
    if (busy) return;
    // Tapping a taken supplement undoes the most recent intake that day.
    if (taken) undo.mutate(intakes[intakes.length - 1].id);
    else take.mutate({ supplementId: supplement.id, date });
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

/** Today's supplements as a checklist: one tap logs the usual dose, and so does scanning one's
 * barcode. A barcode that isn't yours yet starts a new supplement. */
export function SupplementsTodayCard() {
  const today = useToday();
  const day = useSupplementDay(today);
  const lookup = useSupplementBarcode();
  const take = useTakeSupplement();
  const [scanning, setScanning] = useState(false);
  const [adding, setAdding] = useState<{ draft: Partial<SupplementInput>; note: string } | null>(null);

  function scanned(barcode: string) {
    setScanning(false);
    lookup.mutate(barcode, {
      onSuccess: ({ supplement, found }) => {
        if (supplement) {
          const dose = formatDose(supplement.dose, supplement.unit);
          take.mutate({ supplementId: supplement.id, date: today }, {
            onSuccess: () => notifications.show({ message: `${supplement.name}: ${dose} logged` }),
          });
        } else if (found) {
          setAdding({ draft: found, note: "From Open Food Facts: check it against the label before saving." });
        }
      },
      // Not known there (or not reachable): start one with just the barcode.
      onError: (error) => setAdding({ draft: { barcode }, note: `${error.message}: fill in the rest.` }),
    });
  }

  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" mb={4}>
        <Text fw={600}>Supplements today</Text>
        <Group gap="xs">
          {canScan() && (
            <ActionIcon
              variant="subtle"
              aria-label="Scan a supplement"
              loading={lookup.isPending || take.isPending}
              onClick={() => setScanning(true)}
            >
              <IconBarcode size={18} />
            </ActionIcon>
          )}
          <Anchor component={Link} to="/supplements" size="sm">
            Manage
          </Anchor>
        </Group>
      </Group>
      {take.error && <Alert color="red">{take.error.message}</Alert>}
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
        <SupplementRow key={item.supplement.id} item={item} date={today} />
      ))}
      <BarcodeScanner opened={scanning} onCode={scanned} onClose={() => setScanning(false)} />
      <SupplementFormModal
        opened={adding !== null}
        supplement={null}
        draft={adding?.draft}
        note={adding?.note}
        onClose={() => setAdding(null)}
      />
    </Card>
  );
}
