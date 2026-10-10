import { Button } from "@mantine/core";
import { IconPlayerPlay } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import type { WorkoutTemplate } from "../../api/client";
import { useStartWorkout } from "../../hooks/useStartWorkout";
import { todayIso } from "../../lib/dates";
import { loadDraft } from "../../lib/workoutDraft";

/**
 * What to do about a workout that's due: "Start" its template today (or "Resume" the workout in
 * progress), otherwise "Log" it, pre-filled. ``quiet`` tones it down, e.g. for a missed one.
 */
export function DueAction({
  type,
  date,
  title,
  template,
  back,
  quiet = false,
}: {
  type: string;
  date: string;
  title: string | null;
  template: WorkoutTemplate | undefined;
  /** Where "Log" returns to after saving. */
  back: string;
  quiet?: boolean;
}) {
  const { start, starting } = useStartWorkout();
  const [inProgress] = useState(() => loadDraft("new"));
  if (template && date === todayIso()) {
    // One workout at a time: finish (or discard) the one in progress first.
    if (inProgress) {
      return (
        <Button size="compact-sm" component={Link} to="/workouts/session">
          Resume
        </Button>
      );
    }
    return (
      <Button
        size="compact-sm"
        leftSection={<IconPlayerPlay size={14} />}
        loading={starting === template.id}
        onClick={() => void start(template)}
      >
        Start
      </Button>
    );
  }
  const params = new URLSearchParams({ type, date, title: title ?? "", back });
  return (
    <Button
      size="compact-sm"
      variant={quiet ? "default" : "filled"}
      component={Link}
      to={`/activities/new?${params}`}
    >
      Log
    </Button>
  );
}
