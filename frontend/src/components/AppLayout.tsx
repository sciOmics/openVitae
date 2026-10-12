import {
  ActionIcon,
  AppShell,
  Avatar,
  Button,
  Center,
  Group,
  Image,
  Loader,
  Menu,
  Modal,
  NavLink,
  Stack,
  Text,
  Title,
  UnstyledButton,
  em,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconActivity,
  IconBarbell,
  IconBottle,
  IconCalendarStats,
  IconChartLine,
  IconDots,
  IconFirstAidKit,
  IconFlag,
  IconHome,
  IconTrophy,
  IconLogout,
  IconPill,
  IconRun,
  IconScale,
  IconSettings,
  IconShoe,
  IconTarget,
  type Icon,
} from "@tabler/icons-react";
import { Suspense, useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { useLogout } from "../api/auth";
import type { User } from "../api/client";
import { useToday } from "../lib/useToday";
import { useOutbox, useOutboxSender } from "../hooks/useOutbox";
import { changes } from "../lib/outbox";
import { ErrorBoundary } from "./ErrorBoundary";
import { KeepForOffline, OfflineBanner } from "./OfflineBanner";

// ``also`` lists other paths that light up the item, e.g. the screens behind "More".
type NavItem = { to: string; label: string; icon: Icon; also?: string[] };

const PRIMARY: NavItem[] = [
  { to: "/", label: "Home", icon: IconHome },
  { to: "/activities", label: "Activities", icon: IconActivity, also: ["/plan"] },
  { to: "/workouts", label: "Workouts", icon: IconBarbell },
  { to: "/body", label: "Body", icon: IconScale },
];
const SECONDARY: NavItem[] = [
  { to: "/report", label: "Weekly report", icon: IconCalendarStats },
  { to: "/insights", label: "Load and recovery", icon: IconChartLine },
  { to: "/running", label: "Running", icon: IconRun },
  { to: "/goals", label: "Goals", icon: IconTarget },
  { to: "/races", label: "Races", icon: IconFlag },
  { to: "/records", label: "Records", icon: IconTrophy },
  { to: "/supplements", label: "Supplements", icon: IconPill },
  { to: "/symptoms", label: "Symptoms", icon: IconFirstAidKit },
  { to: "/gear", label: "Gear", icon: IconShoe },
  { to: "/fuel", label: "Fuel", icon: IconBottle },
  { to: "/settings", label: "Settings", icon: IconSettings },
];
// Wide screens list everything; the phone tab bar keeps four and puts the rest under More.
const SIDEBAR_ITEMS = [...PRIMARY, ...SECONDARY];
const TAB_ITEMS: NavItem[] = [
  ...PRIMARY,
  { to: "/more", label: "More", icon: IconDots, also: ["/report", "/insights", "/running", "/goals", "/races", "/records", "/gear", "/fuel", "/settings", "/supplements", "/symptoms"] },
];

function isActive(item: NavItem, pathname: string): boolean {
  if (item.to === "/") return pathname === "/";
  return [item.to, ...(item.also ?? [])].some((path) => pathname.startsWith(path));
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

/**
 * Frame for signed-in screens: a header, then navigation as a sidebar on wide screens or a
 * tab bar along the bottom on phones.
 */
export function AppLayout({ user }: { user: User }) {
  const logout = useLogout();
  const { pathname } = useLocation();
  const today = useToday();
  // Changes made without a connection are sent from here, whichever screen is open.
  useOutboxSender(user.id);
  const unsent = useOutbox(user.id).filter((entry) => !entry.refused).length;
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const isPhone = useMediaQuery(`(max-width: ${em(767)})`, false, {
    getInitialValueInEffect: false,
  });

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 220, breakpoint: "sm", collapsed: { mobile: true } }}
      footer={{ height: 64, collapsed: !isPhone }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <UnstyledButton component={Link} to="/">
            <Group gap="xs">
              <Image src="/logo.svg" alt="" w={28} h={28} />
              <Title order={4}>openVitae</Title>
            </Group>
          </UnstyledButton>
          <Menu position="bottom-end" width={200}>
            <Menu.Target>
              <ActionIcon variant="subtle" radius="xl" size="lg" aria-label="Account menu">
                <Avatar color="teal" radius="xl" size={32}>
                  {initials(user.display_name)}
                </Avatar>
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>
                <Text size="sm" fw={500} c="bright">
                  {user.display_name}
                </Text>
                <Text size="xs">@{user.username}</Text>
              </Menu.Label>
              <Menu.Divider />
              <Menu.Item component={Link} to="/settings" leftSection={<IconSettings size={16} />}>
                Settings
              </Menu.Item>
              <Menu.Item
                leftSection={<IconLogout size={16} />}
                onClick={() => (unsent > 0 ? setConfirmingSignOut(true) : logout.mutate())}
                disabled={logout.isPending}
              >
                Sign out
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </AppShell.Header>

      {/* Only the navigation in view is rendered: a collapsed one is merely moved off-screen,
          and would still be read out and reachable with Tab. */}
      {!isPhone && (
        <AppShell.Navbar p="xs">
          {SIDEBAR_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              component={Link}
              to={item.to}
              label={item.label}
              leftSection={<item.icon size={18} />}
              active={isActive(item, pathname)}
            />
          ))}
        </AppShell.Navbar>
      )}

      {isPhone && (
        <AppShell.Footer>
          <Group h="100%" grow gap={0}>
            {TAB_ITEMS.map((item) => {
              const active = isActive(item, pathname);
              return (
                <UnstyledButton
                  key={item.to}
                  component={Link}
                  to={item.to}
                  h="100%"
                  aria-current={active ? "page" : undefined}
                >
                  <Stack gap={2} align="center" c={active ? "teal" : "dimmed"}>
                    <item.icon size={22} />
                    <Text size="xs" fw={active ? 600 : 400}>
                      {item.label}
                    </Text>
                  </Stack>
                </UnstyledButton>
              );
            })}
          </Group>
        </AppShell.Footer>
      )}

      <AppShell.Main>
        <KeepForOffline />
        <OfflineBanner userId={user.id} />
        {/* Screens that load on demand show a spinner here, inside the frame. A screen that
            breaks shows what happened here too, and going to another one starts afresh. So
            does a new day: forms and day views start from today, not the day the app opened. */}
        <ErrorBoundary key={`${pathname} ${today}`}>
          <Suspense
            fallback={
              <Center py="xl">
                <Loader />
              </Center>
            }
          >
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </AppShell.Main>

      <Modal opened={confirmingSignOut} onClose={() => setConfirmingSignOut(false)} title="Sign out?">
        <Stack>
          <Text size="sm">
            {changes(unsent)} made without a connection {unsent === 1 ? "hasn't" : "haven't"} been
            sent yet. They stay on this phone and are sent when you sign in again.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmingSignOut(false)}>
              Cancel
            </Button>
            <Button
              loading={logout.isPending}
              onClick={() => logout.mutate(undefined, { onSettled: () => setConfirmingSignOut(false) })}
            >
              Sign out
            </Button>
          </Group>
        </Stack>
      </Modal>
    </AppShell>
  );
}
