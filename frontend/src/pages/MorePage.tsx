import { Card, Container, NavLink, Stack, Title } from "@mantine/core";
import { IconChevronRight } from "@tabler/icons-react";
import { Link } from "react-router";
import { MORE_NAV } from "../components/navigation";

/** Less-used screens, collected under one tab on phones. */
export function MorePage() {
  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>More</Title>
        <Card withBorder p={0}>
          {MORE_NAV.map((link) => (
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
