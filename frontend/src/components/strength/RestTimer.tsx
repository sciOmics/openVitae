import { ActionIcon, Affix, Button, Group, Paper, Text, VisuallyHidden } from "@mantine/core";
import { IconMinus, IconPlus, IconX } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { adjustPreferredRest, restEndsAt } from "../../lib/rest";
import { formatDuration } from "../../lib/units";

/**
 * Counts down a rest between sets, floating above the tab bar. ``until`` is the end time in
 * milliseconds; changing it restarts the countdown.
 */
export function RestTimer({
  until,
  onChange,
}: {
  until: number | null;
  onChange: (until: number | null) => void;
}) {
  // The time now, and the length of this rest (for the ring): from when it began or last changed.
  const [clock, setClock] = useState(() => ({ now: Date.now(), total: 0 }));

  useEffect(() => {
    if (until === null) return;
    const total = Math.max(1000, until - Date.now());
    const tick = () => setClock({ now: Date.now(), total });
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 250);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [until]);

  const { now, total } = clock;
  const remaining = until === null ? 0 : Math.ceil((until - now) / 1000);
  const finished = until !== null && remaining <= 0;
  const share = until === null || total === 0 ? 1 : Math.min(1, Math.max(0, (until - now) / total));

  useEffect(() => {
    if (!finished) return;
    navigator.vibrate?.([200, 100, 200]);
    const hide = setTimeout(() => onChange(null), 4000);
    return () => clearTimeout(hide);
  }, [finished, onChange]);

  if (until === null) return null;

  function adjust(by: number) {
    adjustPreferredRest(by);
    onChange(restEndsAt(Math.max(remaining, 0) + by));
  }

  return (
    // Just above the tab bar, which the iPhone's home bar makes taller.
    <Affix
      position={{ bottom: "calc(80px + env(safe-area-inset-bottom, 0px))", left: 16, right: 16 }}
      zIndex={150}
    >
      <Paper shadow="md" withBorder p="xs" radius="md" maw={420} mx="auto">
        <Group justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <svg
              className="ov-rest"
              width={36}
              height={36}
              viewBox="0 0 56 56"
              data-ending={(!finished && remaining <= 10) || undefined}
              data-done={finished || undefined}
              style={{ "--p": share } as React.CSSProperties}
              aria-hidden
            >
              <circle className="track" cx="28" cy="28" r="24" />
              <circle className="left" cx="28" cy="28" r="24" />
            </svg>
            <Text fw={600} size="lg" c={finished ? "primary" : undefined}>
              {finished ? "Rest done" : `Rest ${formatDuration(remaining)}`}
            </Text>
          </Group>
          {/* Read out once at the end, not every second. */}
          <VisuallyHidden aria-live="polite">{finished ? "Rest done" : ""}</VisuallyHidden>
          <Group gap={4} wrap="nowrap">
            <ActionIcon variant="default" aria-label="15 seconds less" onClick={() => adjust(-15)}>
              <IconMinus size={16} />
            </ActionIcon>
            <ActionIcon variant="default" aria-label="15 seconds more" onClick={() => adjust(15)}>
              <IconPlus size={16} />
            </ActionIcon>
            <Button size="xs" variant="subtle" leftSection={<IconX size={14} />} onClick={() => onChange(null)}>
              Skip
            </Button>
          </Group>
        </Group>
      </Paper>
    </Affix>
  );
}
