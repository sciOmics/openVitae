import { Alert, Anchor } from "@mantine/core";
import { IconShoe } from "@tabler/icons-react";
import { Link } from "react-router";
import { useGear } from "../../api/gear";
import { useUnits } from "../../hooks/useUnits";
import { formatDistance } from "../../lib/units";

// How far into its planned life a pair of shoes gets mentioned on Home.
const NEAR_THE_END = 0.9;

/** A nudge about shoes near or past the distance they were meant to last. */
export function GearAlert() {
  const units = useUnits();
  const gear = useGear();
  const worn = (gear.data ?? []).filter(
    (g) => !g.retired_on && g.retire_at_m && g.distance_m >= g.retire_at_m * NEAR_THE_END,
  );
  if (worn.length === 0) return null;
  return (
    <Alert color="yellow" icon={<IconShoe />} title="Shoes near the end of their life">
      {worn.map((g) => {
        const used = formatDistance(g.distance_m, units.distance, 0);
        const limit = formatDistance(g.retire_at_m!, units.distance, 0);
        return (
          <div key={g.id}>
            {g.name}: {used} of {limit}
            {g.distance_m >= g.retire_at_m! ? ", past their planned life." : "."}
          </div>
        );
      })}
      <Anchor component={Link} to="/gear" size="sm">
        See gear
      </Anchor>
    </Alert>
  );
}
