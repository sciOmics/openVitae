import { Card, Container, NavLink, Stack, Title } from "@mantine/core";
import { IconChevronRight } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";
import { BackLink } from "../components/BackLink";
import { AboutCard } from "../components/settings/AboutCard";
import { AccessTokensCard } from "../components/settings/AccessTokensCard";
import { AppearanceCard } from "../components/settings/AppearanceCard";
import { NamedByPage } from "../components/settings/namedByPage";
import { ChangePasswordCard } from "../components/settings/ChangePasswordCard";
import { CoachCard } from "../components/settings/CoachCard";
import { DataCard } from "../components/settings/DataCard";
import { FeaturesCard } from "../components/settings/FeaturesCard";
import { MetricsCard } from "../components/settings/MetricsCard";
import { GarminCard } from "../components/settings/GarminCard";
import { NotificationsCard } from "../components/settings/NotificationsCard";
import { OwnCatalogCard } from "../components/settings/OwnCatalogCard";
import { PeopleCard } from "../components/settings/PeopleCard";
import { ProfileCard } from "../components/settings/ProfileCard";
import { SETTINGS_SECTIONS, settingsPath, type SettingsSection } from "../components/settings/sections";
import { TwoFactorCard } from "../components/settings/TwoFactorCard";
import { WorkoutsCard } from "../components/settings/WorkoutsCard";
import { useAuthStatus } from "../api/auth";
import { useFeatures } from "../lib/features";

/** What each section holds. */
const CONTENT: Record<string, () => ReactNode> = {
  profile: () => <ProfileCard />,
  appearance: () => <AppearanceCard />,
  screens: () => (
    <>
      <FeaturesCard />
      <MetricsCard />
    </>
  ),
  workouts: () => <WorkoutsCard />,
  catalog: () => <OwnCatalogCard />,
  notifications: () => <NotificationsCard />,
  garmin: () => <GarminCard />,
  coach: () => <CoachCard />,
  security: () => (
    <>
      <TwoFactorCard />
      <ChangePasswordCard />
      <AccessTokensCard />
    </>
  ),
  people: () => <PeopleCard />,
  data: () => <DataCard />,
  about: () => <AboutCard />,
};

/** The sections this person sees: those for parts of the app they use, and the owner's own. */
function useSections(): SettingsSection[] {
  const { on } = useFeatures();
  const isOwner = useAuthStatus().data?.user?.is_owner ?? false;
  return SETTINGS_SECTIONS.filter((s) => (!s.feature || on(s.feature)) && (!s.ownerOnly || isOwner));
}

/** Settings: a short list of sections, each opening a page of its own. */
export function SettingsPage() {
  const sections = useSections();
  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>Settings</Title>
        <Card withBorder p={0}>
          {sections.map((section) => (
            <NavLink
              key={section.key}
              component={Link}
              to={settingsPath(section.key)}
              label={section.label}
              description={section.description}
              leftSection={<section.icon size={20} />}
              rightSection={<IconChevronRight size={16} />}
            />
          ))}
        </Card>
      </Stack>
    </Container>
  );
}

/** One section of Settings, with the way back to the list. */
export function SettingsSectionPage() {
  const { section: key } = useParams();
  const section = useSections().find((s) => s.key === key);
  if (!section) return <Navigate to="/settings" replace />;
  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/settings" label="Settings" />
        <Title order={2}>{section.label}</Title>
        {/* Sign-in and security holds several cards, each with its own title. */}
        <NamedByPage.Provider value={section.key !== "security"}>{CONTENT[section.key]()}</NamedByPage.Provider>
      </Stack>
    </Container>
  );
}
