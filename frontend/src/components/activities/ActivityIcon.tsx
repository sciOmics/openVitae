import {
  IconActivity,
  IconBandage,
  IconBarbell,
  IconBike,
  IconKarate,
  IconRun,
  IconStairsUp,
  IconStretching,
  IconSwimming,
  IconTreadmill,
  IconTrekking,
  IconWalk,
  IconYoga,
  type Icon,
} from "@tabler/icons-react";

const ICONS: Record<string, Icon> = {
  run: IconRun,
  trail_run: IconTrekking,
  treadmill_run: IconTreadmill,
  walk: IconWalk,
  hike: IconTrekking,
  bike: IconBike,
  swim: IconSwimming,
  stair_climber: IconStairsUp,
  strength: IconBarbell,
  bjj: IconKarate,
  muay_thai: IconKarate,
  yoga: IconYoga,
  mobility: IconStretching,
  rehab: IconBandage,
};

export function ActivityIcon({ type, size = 20 }: { type: string; size?: number }) {
  const TypeIcon = ICONS[type] ?? IconActivity;
  return <TypeIcon size={size} />;
}
