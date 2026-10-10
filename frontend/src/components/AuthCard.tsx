import { Center, Container, Group, Image, Paper, Stack, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";

/** Centered card used by the setup and sign-in screens. */
export function AuthCard({ subtitle, children }: { subtitle: string; children: ReactNode }) {
  return (
    <Center mih="100dvh" p="md">
      <Container size={420} w="100%" p={0}>
        <Paper withBorder shadow="sm" p="xl">
          <Stack gap="lg">
            <Stack gap={4}>
              <Group gap="sm">
                <Image src="/logo.svg" alt="" w={36} h={36} />
                <Title order={2}>openVitae</Title>
              </Group>
              <Text c="dimmed" size="sm">
                {subtitle}
              </Text>
            </Stack>
            {children}
          </Stack>
        </Paper>
      </Container>
    </Center>
  );
}
