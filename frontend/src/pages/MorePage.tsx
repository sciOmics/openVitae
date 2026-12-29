import { Card, Container, NavLink, Stack, Title } from "@mantine/core";
import {
  IconBarbell,
  IconBottle,
  IconCalendarStats,
  IconChartDots,
  IconChartLine,
  IconChevronRight,
  IconFirstAidKit,
  IconFlag,
  IconKarate,
  IconMessageChatbot,
  IconPill,
  IconSalad,
  IconRun,
  IconSettings,
  IconShoe,
  IconTarget,
  IconTrophy,
} from "@tabler/icons-react";
import { Link } from "react-router";

const LINKS = [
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
  },
  {
    to: "/races",
    label: "Races",
    description: "Upcoming races, countdowns and results",
    icon: IconFlag,
  },
  {
    to: "/running",
    label: "Running",
    description: "Race predictions, distance and heart-rate zones per week, aerobic efficiency",
    icon: IconRun,
  },
  {
    to: "/martial-arts",
    label: "Martial arts",
    description: "Mat time per week, your ranks and the training since",
    icon: IconKarate,
  },
  {
    to: "/records",
    label: "Records",
    description: "Your fastest 1 km, 5 km, 10 km and more",
    icon: IconTrophy,
  },
  {
    to: "/food",
    label: "Food",
    description: "What you ate, against your daily targets",
    icon: IconSalad,
  },
  {
    to: "/supplements",
    label: "Supplements",
    description: "What you take, and your streaks",
    icon: IconPill,
  },
  {
    to: "/symptoms",
    label: "Symptoms",
    description: "Aches, injuries and illness",
    icon: IconFirstAidKit,
  },
  { to: "/gear", label: "Gear", description: "Shoes and their mileage", icon: IconShoe },
  {
    to: "/fuel",
    label: "Fuel",
    description: "Gels, chews and drinks for long efforts",
    icon: IconBottle,
  },
  {
    to: "/workouts/exercises",
    label: "Exercise library",
    description: "The exercises your templates use",
    icon: IconBarbell,
  },
  {
    to: "/settings",
    label: "Settings",
    description: "Profile, units and security",
    icon: IconSettings,
  },
];

/** Less-used screens, collected under one tab on phones. */
export function MorePage() {
  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>More</Title>
        <Card withBorder p={0}>
          {LINKS.map((link) => (
            <NavLink
              key={link.to}
              component={Link}
              to={link.to}
              label={link.label}
              description={link.description}
              leftSection={<link.icon size={20} />}
              rightSection={<IconChevronRight size={16} />}
            />
          ))}
        </Card>
      </Stack>
    </Container>
  );
}
