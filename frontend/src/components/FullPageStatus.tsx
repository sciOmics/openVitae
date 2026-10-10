import { Button, Center, Loader, Stack, Text, Title } from "@mantine/core";

export function FullPageLoader() {
  return (
    <Center mih="100dvh">
      <Loader />
    </Center>
  );
}

export function FullPageError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <Center mih="100dvh" p="md">
      <Stack align="center" gap="xs">
        <Title order={3}>Can't reach the openVitae server</Title>
        <Text c="dimmed" ta="center">
          {error.message}
        </Text>
        <Button mt="sm" onClick={() => onRetry()}>
          Try again
        </Button>
      </Stack>
    </Center>
  );
}
