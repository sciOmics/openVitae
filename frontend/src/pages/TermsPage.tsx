import { Alert, Button, Center, Container, Group, Image, Paper, ScrollArea, Stack, Text, Title } from "@mantine/core";
import { useAcceptTerms, useLogout } from "../api/auth";
import { TermsText } from "../components/TermsText";

/** Asked once of each account, before the app: at the first visit, or when the terms change. */
export function TermsPage() {
  const accept = useAcceptTerms();
  const logout = useLogout();
  return (
    <Center mih="100dvh" p="md">
      <Container size={560} w="100%" p={0}>
        <Paper withBorder shadow="sm" p="xl">
          <Stack gap="lg">
            <Group gap="sm">
              <Image src="/logo.svg" alt="" w={36} h={36} />
              <Title order={2}>Before you go on</Title>
            </Group>
            <ScrollArea.Autosize mah="55dvh" type="auto" offsetScrollbars>
              <TermsText />
            </ScrollArea.Autosize>
            {accept.isError && <Alert color="red">{accept.error.message}</Alert>}
            <Stack gap="xs">
              <Button onClick={() => accept.mutate()} loading={accept.isPending} fullWidth>
                I understand, and agree
              </Button>
              <Button variant="subtle" color="gray" onClick={() => logout.mutate()} loading={logout.isPending} fullWidth>
                Sign out
              </Button>
            </Stack>
            <Text size="xs" c="dimmed" ta="center">
              You can read this again any time in Settings → About.
            </Text>
          </Stack>
        </Paper>
      </Container>
    </Center>
  );
}
