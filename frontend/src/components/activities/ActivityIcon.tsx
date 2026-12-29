import {
  IconActivity,
  IconBandage,
  IconBarbell,
  IconBike,
  IconMountain,
  IconRun,
  IconStairsUp,
  IconStretching2,
  IconSwimming,
  IconTreadmill,
  IconTrekking,
  IconWalk,
  IconYoga,
  type Icon,
} from "@tabler/icons-react";
import { disciplineOf } from "../../lib/disciplines";
import { IconBelt, IconGlove } from "../icons";

const ICONS: Record<string, Icon> = {
  run: IconRun,
  trail_run: IconMountain,
  treadmill_run: IconTreadmill,
  walk: IconWalk,
  hike: IconTrekking,
  bike: IconBike,
  swim: IconSwimming,
  stair_climber: IconStairsUp,
  strength: IconBarbell,
  bjj: IconBelt,
  muay_thai: IconGlove,
  yoga: IconYoga,
  mobility: IconStretching2,
  rehab: IconBandage,
};

/** The activity type's glyph, in its discipline's colour when those are on. */
export function ActivityIcon({ type, size = 20 }: { type: string; size?: number }) {
  const TypeIcon = ICONS[type] ?? IconActivity;
  return <TypeIcon size={size} className="ov-glyph" data-discipline={disciplineOf(type)} />;
}

/** The glyph on a tinted square, as rows and the activity page show it. */
export function ActivityTile({ type, size = 34 }: { type: string; size?: number }) {
  return (
    <span
      className="ov-tile"
      data-discipline={disciplineOf(type)}
      style={{ width: size, height: size }}
    >
      <ActivityIcon type={type} size={Math.round(size * 0.6)} />
    </span>
  );
}
