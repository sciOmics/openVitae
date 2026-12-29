import { ActionIcon, Indicator, Popover, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { useAuthStatus } from "../api/auth";
import { useOnline } from "../hooks/useOnline";
import { useOutbox } from "../hooks/useOutbox";
import { STARTED_AT } from "../lib/offlineCache";
import { changes, isWaiting } from "../lib/outbox";

type State = "offline" | "sending" | "sent";

/** The cloud's picture: an arrow going up while sending, a check once sent, struck through
 * without a connection (global.css moves them). */
function Cloud({ state }: { state: State }) {
  return (
    <svg className="ov-sync" data-state={state} width={22} height={22} viewBox="0 0 24 24" aria-hidden>
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4 4 0 0 1-1 8.5H7z" />
      <path className="arrow" d="M12 16v-6m-2.5 2.5L12 10l2.5 2.5" />
      <path className="check" d="M9.5 13.5l2 2 3.5-4" />
      <path className="slash" d="M3 3l18 18" />
    </svg>
  );
}

/**
 * A cloud in the header while the app has no connection or changes are waiting to be sent, with
 * the details a tap away; a check for a moment once they're all sent. Changes the server refused
 * are shown on the screen itself (OfflineBanner), since they need deciding about.
 */
export function SyncStatus({ userId }: { userId: string }) {
  const online = useOnline();
  const status = useAuthStatus();
  // A failed check, or an answer from the kept copy: the server can't be reached.
  const unreachable = status.isError || status.dataUpdatedAt < STARTED_AT;
  const outbox = useOutbox(userId);
  const waiting = outbox.filter(isWaiting);
  const refused = outbox.some((entry) => entry.refused);

  // Waiting changes all sent: a check, for a moment.
  const [seen, setSeen] = useState(waiting.length);
  const [sent, setSent] = useState(false);
  if (seen !== waiting.length) {
    setSeen(waiting.length);
    if (seen > 0 && waiting.length === 0 && !refused) setSent(true);
  }
  useEffect(() => {
    if (!sent) return;
    const done = setTimeout(() => setSent(false), 1600);
    return () => clearTimeout(done);
  }, [sent]);

  const state: State | null =
    !online || unreachable ? "offline" : waiting.length > 0 ? "sending" : sent ? "sent" : null;
  if (state === null) return null;
  if (state === "sent") {
    return (
      <span className="ov-sync-sent" role="status" aria-label="All changes sent">
        <Cloud state="sent" />
      </span>
    );
  }

  const shown = waiting.slice(0, 3).map((entry) => entry.label);
  const label =
    state === "offline"
      ? `${online ? "Can't reach the server" : "Offline"}${waiting.length ? `, ${changes(waiting.length).toLowerCase()} waiting` : ""}`
      : `${changes(waiting.length)} waiting to be sent`;
  return (
    <Popover position="bottom-end" width={280} shadow="md" withArrow>
      <Popover.Target>
        <Indicator
          label={waiting.length}
          size={16}
          disabled={waiting.length === 0}
          offset={4}
          color={refused ? "red" : "primary"}
        >
          <ActionIcon variant="subtle" color="gray" size="lg" aria-label={label}>
            <Cloud state={state} />
          </ActionIcon>
        </Indicator>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          {state === "offline" && (
            <Text size="sm">
              {online ? "Can't reach the openVitae server" : "Offline"}: you're seeing what's kept on
              this phone, and what you log is sent once you're back online.
            </Text>
          )}
          {waiting.length > 0 && (
            <Text size="sm">
              {changes(waiting.length)} waiting to be sent: {shown.join("; ")}
              {waiting.length > shown.length && "…"}
            </Text>
          )}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
