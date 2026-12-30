import { Drawer } from "@mantine/core";
import type { ReactNode } from "react";

/** A panel that slides up from the bottom of the screen, for something quick: save, and it
 * goes, leaving the screen underneath as it was. */
export function BottomSheet({
  opened,
  onClose,
  title,
  children,
}: {
  opened: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      title={title}
      position="bottom"
      styles={{
        content: {
          // As tall as what's in it, up to most of the screen.
          height: "auto",
          maxHeight: "92dvh",
          borderTopLeftRadius: "var(--mantine-radius-lg)",
          borderTopRightRadius: "var(--mantine-radius-lg)",
          maxWidth: 640,
          margin: "0 auto",
        },
        title: { fontWeight: 600 },
        body: { paddingBottom: "calc(var(--mantine-spacing-md) + env(safe-area-inset-bottom))" },
      }}
    >
      {children}
    </Drawer>
  );
}
