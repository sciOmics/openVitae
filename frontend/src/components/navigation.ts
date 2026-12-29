import {
  IconBarbell,
  IconBook2,
  IconBottle,
  IconCalendarStats,
  IconChartDots,
  IconChartLine,
  IconFlag,
  IconHome,
  IconListSearch,
  IconMessageChatbot,
  IconNotebook,
  IconPill,
  IconRun,
  IconSalad,
  IconScale,
  IconSettings,
  IconShoe,
  IconTarget,
  IconTimeline,
  IconTrophy,
  type Icon,
} from "@tabler/icons-react";
import type { Feature } from "../lib/features";
import { IconBelt } from "./icons";

// ``also`` lists other paths that light up the entry, e.g. the plan under Activities.
export type NavEntry = {
  to: string;
  label: string;
  icon: Icon;
  description?: string;
  also?: string[];
  /** The part of the app it belongs to, which can be hidden. */
  feature?: Feature;
};

/** The four screens with a tab of their own on phones. */
export const PRIMARY_NAV: NavEntry[] = [
  { to: "/", label: "Home", icon: IconHome },
  { to: "/activities", label: "Activities", icon: IconTimeline, also: ["/plan"] },
  { to: "/workouts", label: "Workouts", icon: IconBarbell },
  { to: "/body", label: "Body", icon: IconScale },
];

/**
 * Every other screen: the More page on phones, and the rest of the sidebar on wide screens.
 * A new screen goes here, so both show it.
 */
export const MORE_NAV: NavEntry[] = [
  {
    to: "/report",
    label: "Weekly report",
    description: "Your week against the four before",
    icon: IconCalendarStats,
  },
  {
    to: "/coach",
    label: "Coach",
    description: "Ask about your training, recovery and plans",
    icon: IconMessageChatbot,
    feature: "coach",
  },
  {
    to: "/insights",
    label: "Load and recovery",
    description: "Training load over the weeks, HRV and resting heart rate",
    icon: IconChartLine,
  },
  {
    to: "/charts",
    label: "Charts",
    description: "Any measurement or training total over time, side by side",
    icon: IconChartDots,
  },
  {
    to: "/goals",
    label: "Goals and milestones",
    description: "Targets and how far along you are",
    icon: IconTarget,
    feature: "goals",
  },
  {
    to: "/races",
    label: "Races",
    description: "Upcoming races, countdowns and results",
    icon: IconFlag,
    feature: "races",
  },
  {
    to: "/running",
    label: "Running",
    description: "Race predictions, distance and heart-rate zones per week, aerobic efficiency",
    icon: IconRun,
    feature: "running",
  },
  {
    to: "/martial-arts",
    label: "Martial arts",
    description: "Mat time per week, your ranks and the training since",
    icon: IconBelt,
    feature: "martial_arts",
  },
  {
    to: "/martial-arts/techniques",
    label: "Techniques",
    description: "Your library of positions and moves, and class plans",
    icon: IconBook2,
    also: ["/martial-arts/plans"],
    feature: "martial_arts",
  },
  {
    to: "/records",
    label: "Records",
    description: "Your fastest 1 km, 5 km, 10 km and more",
    icon: IconTrophy,
    feature: "running",
  },
  {
    to: "/food",
    label: "Food",
    description: "What you ate, against your daily targets",
    icon: IconSalad,
    feature: "food",
  },
  {
    to: "/supplements",
    label: "Supplements",
    description: "What you take, and your streaks",
    icon: IconPill,
    feature: "supplements",
  },
  {
    to: "/journal",
    label: "Journal",
    description: "How things are going, and aches, injuries and illness",
    icon: IconNotebook,
    also: ["/symptoms"],
    feature: "journal",
  },
  {
    to: "/gear",
    label: "Gear",
    description: "Shoes and their mileage",
    icon: IconShoe,
    feature: "gear",
  },
  {
    to: "/fuel",
    label: "Fuel",
    description: "Gels, chews and drinks for long efforts",
    icon: IconBottle,
    feature: "fuel",
  },
  {
    to: "/workouts/exercises",
    label: "Exercise library",
    description: "The exercises your templates use",
    icon: IconListSearch,
  },
  {
    to: "/settings",
    label: "Settings",
    description: "Profile, units and security",
    icon: IconSettings,
  },
];

/** The entries whose part of the app is on. */
export function visibleNav(entries: NavEntry[], on: (feature?: Feature) => boolean): NavEntry[] {
  return entries.filter((entry) => on(entry.feature));
}
