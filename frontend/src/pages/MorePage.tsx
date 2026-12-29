import { Anchor, Card, Container, NavLink, Stack, Title } from "@mantine/core";
import { IconChevronRight } from "@tabler/icons-react";
import { Link } from "react-router";
import { MORE_NAV, visibleNav } from "../components/navigation";
import { useFeatures } from "../lib/features";

/** Less-used screens, collected under one tab on phones. */
export function MorePage() {
  const { on } = useFeatures();
  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>More</Title>
        <Card withBorder p={0}>
          {visibleNav(MORE_NAV, on).map((link) => (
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
        <Anchor component={Link} to="/settings#features" size="sm" ta="center">
          Show or hide screens
        </Anchor>
      </Stack>
    </Container>
  );
}
