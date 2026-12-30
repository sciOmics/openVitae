import {
  ActionIcon,
  Alert,
  AppShell,
  Avatar,
  Box,
  Button,
  Center,
  Group,
  Image,
  Loader,
  Menu,
  Modal,
  NavLink,
  ScrollArea,
  Stack,
  Text,
  Title,
  UnstyledButton,
  em,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconDots, IconLogout, IconSettings } from "@tabler/icons-react";
import { Suspense, useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { useLogout } from "../api/auth";
import type { User } from "../api/client";
import { useProfile } from "../api/profile";
import { setAppearance } from "../lib/appearance";
import { SchemeControl } from "./SchemeControl";
import { SyncStatus } from "./SyncStatus";
import { useStorageFull } from "../lib/storage";
import { useToday } from "../lib/useToday";
import { useOutbox, useOutboxSender } from "../hooks/useOutbox";
import { changes, isWaiting } from "../lib/outbox";
import { ErrorBoundary } from "./ErrorBoundary";
import { KeepForOffline, OfflineBanner } from "./OfflineBanner";
import { MORE_NAV, PRIMARY_NAV, visibleNav, type NavEntry } from "./navigation";
import { HiddenFeatureNotice } from "./HiddenFeatureNotice";
import { useFeatures } from "../lib/features";
import { activeEntry } from "../lib/navigation";

// Wide screens list everything; the phone tab bar keeps four and puts the rest under More.
const TAB_ITEMS: NavEntry[] = [
  ...PRIMARY_NAV,
  { to: "/more", label: "More", icon: IconDots, also: MORE_NAV.map((entry) => entry.to) },
];

/** The index of the entry to light up for ``pathname``, or -1. */
function activeIndex(items: NavEntry[], pathname: string): number {
  return activeEntry(
    items.map((item) => [item.to, ...(item.also ?? [])]),
    pathname,
  );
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
  const unsent = useOutbox(user.id).filter(isWaiting).length;
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  // The look follows the person: whatever another device chose last.
  const profile = useProfile().data;
  useEffect(() => {
    if (profile) setAppearance({ theme: profile.theme, disciplineColors: profile.discipline_colors });
  }, [profile]);
  const features = useFeatures();
  const storageFull = useStorageFull();
  // Only the parts of the app that are on.
  const sidebarItems = visibleNav([...PRIMARY_NAV, ...MORE_NAV], features.on);
  const sidebarActive = activeIndex(sidebarItems, pathname);
  const tabActive = activeIndex(TAB_ITEMS, pathname);
  const isPhone = useMediaQuery(`(max-width: ${em(767)})`, false, {
    getInitialValueInEffect: false,
  });
  // A workout keeps the whole screen: its own bar, with Finish, takes the tab bar's place.
  const tabBar = isPhone && !pathname.startsWith("/workouts/session");

  return (
    <AppShell
      // The header is taller by the iPhone's notch, if any (global.css pads it out). The footer
      // isn't given the home bar's room here: Mantine adds that to its height and padding itself.
      header={{ height: "calc(56px + env(safe-area-inset-top, 0px))" }}
      navbar={{ width: 220, breakpoint: "sm", collapsed: { mobile: true } }}
      footer={{ height: 64, collapsed: !tabBar }}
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
          <Group gap={6} wrap="nowrap">
            <SyncStatus userId={user.id} />
            <Menu position="bottom-end" width={240}>
              <Menu.Target>
                <ActionIcon variant="subtle" radius="xl" size="lg" aria-label="Account menu">
                  <Avatar color="primary" radius="xl" size={32}>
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
                <Menu.Label>Light or dark</Menu.Label>
                <Box px={6} pb={6}>
                  <SchemeControl size="xs" />
                </Box>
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
        </Group>
      </AppShell.Header>

      {/* Only the navigation in view is rendered: a collapsed one is merely moved off-screen,
          and would still be read out and reachable with Tab. */}
      {!isPhone && (
        <AppShell.Navbar p="xs">
          {/* Scrolls when the window is too short for every screen. */}
          <AppShell.Section grow component={ScrollArea}>
            {sidebarItems.map((item, index) => (
              <NavLink
                key={item.to}
                component={Link}
                to={item.to}
                label={item.label}
                leftSection={<item.icon size={18} />}
                active={index === sidebarActive}
                aria-current={index === sidebarActive ? "page" : undefined}
              />
            ))}
          </AppShell.Section>
        </AppShell.Navbar>
      )}

      {tabBar && (
        <AppShell.Footer>
          <Box h="100%" className="ov-tabs">
            {/* Slides to the tab that's open. */}
            {tabActive >= 0 && (
              <span
                className="ov-tab-pill"
                aria-hidden
                style={{
                  width: `calc(100% / ${TAB_ITEMS.length} - 32px)`,
                  transform: `translateX(calc(${tabActive} * (100% + 32px) + 16px))`,
                }}
              />
            )}
            <Group h="100%" grow gap={0}>
              {TAB_ITEMS.map((item, index) => {
                const active = index === tabActive;
                return (
                  <UnstyledButton
                    key={item.to}
                    component={Link}
                    to={item.to}
                    h="100%"
                    className="ov-tab"
                    aria-current={active ? "page" : undefined}
                  >
                    <Stack gap={2} align="center" c={active ? "primary" : "dimmed"}>
                      <item.icon size={22} className="ov-tab-icon" data-active={active || undefined} />
                      <Text size="xs" fw={active ? 600 : 400}>
                        {item.label}
                      </Text>
                    </Stack>
                  </UnstyledButton>
                );
              })}
            </Group>
          </Box>
        </AppShell.Footer>
      )}

      <AppShell.Main>
        <KeepForOffline />
        <OfflineBanner userId={user.id} />
        {storageFull && (
          <Alert color="red" title="No room left on this device" mb="md">
            A workout under way and changes made without a connection are kept only while the app
            stays open. Leave it open until they're saved, or free up space on the device.
          </Alert>
        )}
        <HiddenFeatureNotice />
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
