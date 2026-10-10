import { Badge } from "@mantine/core";
import { IconCheck, IconClock, IconPlayerSkipForward, IconX } from "@tabler/icons-react";
import type { PlannedStatus } from "../../api/client";
import { STATUS_META } from "../../lib/planning";

const ICONS = {
  planned: IconClock,
  completed: IconCheck,
  missed: IconX,
  skipped: IconPlayerSkipForward,
};

/** A planned workout's status as an icon and a word, so it never relies on colour alone. */
export function PlannedStatusBadge({ status }: { status: PlannedStatus }) {
  const { label, color } = STATUS_META[status];
  const Icon = ICONS[status];
  return (
    <Badge
      variant="light"
      color={color}
      leftSection={<Icon size={12} stroke={2.5} />}
      style={{ flexShrink: 0 }}
    >
      {label}
    </Badge>
  );
}
