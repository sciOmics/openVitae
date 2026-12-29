import { Anchor, Group } from "@mantine/core";
import { IconChevronLeft } from "@tabler/icons-react";
import { Link } from "react-router";

/**
 * The way back to the screen above this one. The app installed on an iPhone has no browser
 * back button, so a detail screen without one is a dead end.
 */
export function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Anchor component={Link} to={to} size="sm" w="fit-content">
      <Group gap={4} wrap="nowrap">
        <IconChevronLeft size={14} aria-hidden />
        {label}
      </Group>
    </Anchor>
  );
}
