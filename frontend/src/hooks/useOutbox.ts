import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { flush, forgetSent, snapshot, subscribe, waiting, type OutboxEntry } from "../lib/outbox";

/** This person's changes in the outbox: waiting to be sent, refused by the server, or sent
 * moments ago (see ``isWaiting``). */
export function useOutbox(userId: string | undefined): OutboxEntry[] {
  const all = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => all.filter((entry) => entry.userId === userId), [all, userId]);
}

// How often to try again while changes wait and the phone seems to be online.
const RETRY_MS = 20_000;

/**
 * Send what's waiting whenever there's a chance (on start, back online, back on screen, and
 * every little while), then refresh what it changed.
 */
export function useOutboxSender(userId: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    // Sent before the app last closed: what the server has is loaded afresh now.
    forgetSent(userId);
    let running = false;
    const run = async () => {
      if (running || !navigator.onLine || waiting(userId).length === 0) return;
      running = true;
      try {
        const refresh = await flush(userId);
        await Promise.all(refresh.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      } finally {
        // Only now do the sent changes stop showing: the screens have what the server has.
        forgetSent(userId);
        running = false;
      }
    };
    const tryNow = () => void run();
    const onShow = () => {
      if (document.visibilityState === "visible") tryNow();
    };
    tryNow();
    const timer = window.setInterval(tryNow, RETRY_MS);
    window.addEventListener("online", tryNow);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", tryNow);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [userId, queryClient]);
}
