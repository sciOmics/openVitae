import { Alert, Card, Select, Skeleton, Stack, Switch, Text } from "@mantine/core";
import type { Profile } from "../../api/client";
import { useProfile, useUpdateProfile } from "../../api/profile";
import { EFFORT_SCALES, type EffortScale } from "../../lib/effort";
import { REST_CHOICES, restLabel } from "../../lib/rest";
import { CardTitle } from "./CardTitle";

/** How workouts go unless an exercise says otherwise: how sets are rated, and the rest after
 * each; and whether the next workout is suggested. Saved as soon as it's changed. */
export function WorkoutsCard() {
  const profile = useProfile();
  const save = useUpdateProfile();
  if (!profile.data) return <Skeleton h={160} />;
  const { effort_scale, rest_s, suggest_next } = profile.data;
  const change = (body: Partial<Pick<Profile, "effort_scale" | "rest_s" | "suggest_next">>) =>
    save.mutate(body);

  return (
    <Card withBorder>
      <Stack gap="sm">
        <div>
          <CardTitle>Workouts</CardTitle>
          <Text size="sm" c="dimmed">
            Effort and rest are for every exercise, unless you change them for one (Workouts → Exercise library).
          </Text>
        </div>
        {save.error && <Alert color="red">{save.error.message}</Alert>}
        <Select
          label="How hard each set was"
          description="Rated after ticking a set, if you like; it suggests what to try next time"
          data={EFFORT_SCALES.map((s) => ({ value: s.value, label: `${s.label}: ${s.description.toLowerCase()}` }))}
          value={effort_scale}
          allowDeselect={false}
          onChange={(value) => value && change({ effort_scale: value as EffortScale })}
        />
        {effort_scale === "rir" && (
          <Text size="xs" c="dimmed" mt={-6}>
            Holds and carries, which have no reps, are rated easy, moderate or hard instead.
          </Text>
        )}
        <Select
          label="Rest after a set"
          description="A countdown after you tick a set; off for none"
          data={REST_CHOICES.map((s) => ({ value: String(s), label: restLabel(s) }))}
          value={String(rest_s)}
          allowDeselect={false}
          onChange={(value) => value !== null && change({ rest_s: Number(value) })}
        />
        <Switch
          label="Suggest the next workout"
          description="Templates in the same rotation group take turns: the one done least recently is marked Up next, and Home offers to start it"
          checked={suggest_next}
          onChange={(event) => change({ suggest_next: event.currentTarget.checked })}
        />
      </Stack>
    </Card>
  );
}
