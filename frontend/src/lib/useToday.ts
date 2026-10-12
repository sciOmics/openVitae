import { useEffect, useState } from "react";
import { todayIso } from "./dates";

/** Milliseconds until just after the next midnight on this device. */
function untilMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  return next.getTime() - now.getTime();
}

/**
 * Today's date on this device, kept current: at midnight, and when the app comes back to the
 * screen (a phone suspends timers in the background), so an app left open overnight moves on.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => todayIso());
  useEffect(() => {
    let timer = 0;
    const check = () => setToday(todayIso()); // the same date changes nothing
    const schedule = () => {
      timer = window.setTimeout(() => {
        check();
        schedule();
      }, untilMidnight());
    };
    const onShow = () => {
      if (document.visibilityState === "visible") check();
    };
    schedule();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
  return today;
}
