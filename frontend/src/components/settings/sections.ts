/** Settings, in sections: a list at /settings, and each section a page of its own. */
import {
  IconDeviceWatch,
  IconCategory,
  IconDatabase,
  IconEye,
  IconInfoCircle,
  IconBarbell,
  IconBell,
  IconMessageChatbot,
  IconPalette,
  IconShieldLock,
  IconUser,
  IconUsers,
  type Icon,
} from "@tabler/icons-react";
import type { Feature } from "../../lib/features";

export type SettingsSection = {
  key: string;
  label: string;
  description: string;
  icon: Icon;
  /** Shown only while this part of the app is on. */
  feature?: Feature;
  /** Only for the server's owner. */
  ownerOnly?: boolean;
};

export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    key: "profile",
    label: "Profile and units",
    description: "You, your units, heart-rate zones",
    icon: IconUser,
  },
  {
    key: "appearance",
    label: "Appearance",
    description: "Light or dark, theme, colours",
    icon: IconPalette,
  },
  {
    key: "workouts",
    label: "Workouts",
    description: "Rating sets, and rest between them",
    icon: IconBarbell,
  },
  { key: "screens", label: "Screens", description: "Show or hide parts of the app and measurements", icon: IconEye },
  {
    key: "catalog",
    label: "Your own types and measurements",
    description: "Activity types and measurements of your own",
    icon: IconCategory,
  },
  {
    key: "notifications",
    label: "Notifications",
    description: "Reminders, alerts and the weekly summary",
    icon: IconBell,
  },
  {
    key: "garmin",
    label: "Garmin Connect",
    description: "Activities and readings from your watch",
    icon: IconDeviceWatch,
    feature: "garmin",
  },
  {
    key: "coach",
    label: "Coach",
    description: "The model it asks, and what it may look at",
    icon: IconMessageChatbot,
    feature: "coach",
  },
  {
    key: "security",
    label: "Sign-in and security",
    description: "Two-factor sign-in, password, access tokens",
    icon: IconShieldLock,
  },
  {
    key: "people",
    label: "People",
    description: "Invite others, and help them back in",
    icon: IconUsers,
    ownerOnly: true,
  },
  {
    key: "data",
    label: "Your data",
    description: "Export, import and backups",
    icon: IconDatabase,
  },
  {
    key: "about",
    label: "About",
    description: "Version, licence and source code",
    icon: IconInfoCircle,
  },
];

/** The path to a section, e.g. "/settings/security". */
export const settingsPath = (key: string) => `/settings/${key}`;
