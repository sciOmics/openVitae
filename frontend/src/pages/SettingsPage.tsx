import { Container, Stack, Title } from "@mantine/core";
import { AboutCard } from "../components/settings/AboutCard";
import { AccessTokensCard } from "../components/settings/AccessTokensCard";
import { AppearanceCard } from "../components/settings/AppearanceCard";
import { ChangePasswordCard } from "../components/settings/ChangePasswordCard";
import { CoachCard } from "../components/settings/CoachCard";
import { DataCard } from "../components/settings/DataCard";
import { FeaturesCard } from "../components/settings/FeaturesCard";
import { GarminCard } from "../components/settings/GarminCard";
import { NotificationsCard } from "../components/settings/NotificationsCard";
import { OwnCatalogCard } from "../components/settings/OwnCatalogCard";
import { ProfileCard } from "../components/settings/ProfileCard";
import { TwoFactorCard } from "../components/settings/TwoFactorCard";
import { useFeatures } from "../lib/features";

export function SettingsPage() {
  const { on } = useFeatures();
  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>Settings</Title>
        <AppearanceCard />
        <FeaturesCard />
        <ProfileCard />
        <OwnCatalogCard />
        <Title order={4} mt="sm">
          Connections
        </Title>
        {on("garmin") && <GarminCard />}
        <NotificationsCard />
        {on("coach") && <CoachCard />}
        <Title order={4} mt="sm">
          Security
        </Title>
        <TwoFactorCard />
        <ChangePasswordCard />
        <AccessTokensCard />
        <Title order={4} mt="sm">
          Data
        </Title>
        <DataCard />
        <Title order={4} mt="sm">
          About
        </Title>
        <AboutCard />
      </Stack>
    </Container>
  );
}
