import { ActionIcon, Alert, Anchor, Card, Group, Loader, Stack, Text, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconBarcode, IconCheck } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  useSupplementBarcode,
  useSupplementDay,
  useTakeSupplement,
  useUndoIntake,
} from "../../api/supplements";
import { useAuthStatus } from "../../api/auth";
import type { SupplementInput } from "../../api/client";
import { useOutbox } from "../../hooks/useOutbox";
import { canScan } from "../../lib/barcode";
import { checklist, formatDose, scheduleLabel, type ChecklistRow } from "../../lib/supplements";
import { useToday } from "../../lib/useToday";
import { BarcodeScanner } from "../food/BarcodeScanner";
import { SupplementFormModal } from "./SupplementFormModal";

function SupplementRow({ row, date }: { row: ChecklistRow; date: string }) {
  const take = useTakeSupplement();
  const undo = useUndoIntake();
  const { supplement, intakeIds } = row;
  const taken = intakeIds.length > 0;
  const busy = take.isPending || undo.isPending;
  const label = `${supplement.name}: ${formatDose(supplement.dose, supplement.unit)}`;

  function toggle() {
    if (busy) return;
    // Tapping a taken supplement undoes the most recent intake that day.
    if (taken) undo.mutate({ intakeId: intakeIds[intakeIds.length - 1], date, label });
    else take.mutate({ supplementId: supplement.id, date, label });
  }

  const details = [
    formatDose(supplement.dose, supplement.unit),
    supplement.schedule !== "daily" && scheduleLabel(supplement.schedule),
    supplement.streak_days ? `${supplement.streak_days}-day streak` : null,
    intakeIds.length > 1 && `taken ${intakeIds.length}× today`,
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
          color="primary"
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
  const outbox = useOutbox(useAuthStatus().data?.user?.id);
  const rows = useMemo(() => (day.data ? checklist(day.data, outbox) : []), [day.data, outbox]);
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
          const label = `${supplement.name}: ${dose}`;
          take.mutate({ supplementId: supplement.id, date: today, label }, {
            onSuccess: () => notifications.show({ message: `${label} logged` }),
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
      {rows.map((row) => (
        <SupplementRow key={row.supplement.id} row={row} date={today} />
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
