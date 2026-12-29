import { Text } from "@mantine/core";
import { useContext, type ReactNode } from "react";
import { NamedByPage } from "./namedByPage";

/** A settings card's title, left out where the page's heading says the same. */
export function CardTitle({ children }: { children: ReactNode }) {
  return useContext(NamedByPage) ? null : <Text fw={500}>{children}</Text>;
}
