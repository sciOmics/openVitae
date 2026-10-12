import { Button, Center, Group, Stack, Text, Title } from "@mantine/core";
import { Component, type ReactNode } from "react";
import { isStaleScreen, reloadForUpdate } from "../lib/reload";

type Props = {
  children: ReactNode;
  /** Fill the screen, for errors outside the app's frame. */
  fullPage?: boolean;
};

type State = { error: Error | null };

/**
 * What broke and a way out, instead of a blank page. A screen whose file is gone because
 * openVitae was updated reloads the app instead, once. A workout in progress is kept on the
 * device, so reloading loses nothing.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    if (isStaleScreen(error)) reloadForUpdate();
  }

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    const stale = isStaleScreen(error);
    return (
      <Center mih={this.props.fullPage ? "100dvh" : undefined} py="xl" px="md">
        <Stack align="center" gap="xs" maw={420}>
          <Title order={3} ta="center">
            {stale ? "openVitae was updated" : "Something went wrong"}
          </Title>
          <Text c="dimmed" ta="center">
            {stale
              ? "Reload to get the new version."
              : "This screen ran into a problem. Reloading usually fixes it, and anything you were logging is kept."}
          </Text>
          {!stale && (
            <Text size="xs" c="dimmed" ta="center">
              {error.message}
            </Text>
          )}
          <Group mt="sm">
            <Button onClick={() => window.location.reload()}>Reload</Button>
            <Button component="a" href="/" variant="default">
              Go to Home
            </Button>
          </Group>
        </Stack>
      </Center>
    );
  }
}
