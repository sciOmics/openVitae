import { Anchor, Badge, Group, Stack, Text, type TextProps } from "@mantine/core";
import { IconBrandYoutube, IconExternalLink } from "@tabler/icons-react";
import type { TechniqueLevel } from "../../api/client";
import { levelOf, splitLinks, youtubeId } from "../../lib/techniques";

/** Notes as written, with their links made into links. */
export function NotesText({ text, ...props }: { text: string } & TextProps) {
  return (
    <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }} {...props}>
      {splitLinks(text).map((part, index) =>
        part.url ? (
          <Anchor key={index} href={part.url} target="_blank" rel="noopener noreferrer" inherit>
            {part.text}
          </Anchor>
        ) : (
          part.text
        ),
      )}
    </Text>
  );
}

function linkLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    if (youtubeId(url)) return parsed.pathname.startsWith("/shorts/") ? "YouTube short" : "YouTube video";
    return host + (parsed.pathname.length > 1 ? parsed.pathname : "");
  } catch {
    return url;
  }
}

/** Links (videos, mostly), each opening in a new tab. */
export function LinkList({ links }: { links: string[] }) {
  if (links.length === 0) return null;
  return (
    <Stack gap={4}>
      {links.map((url) => (
        <Anchor key={url} href={url} target="_blank" rel="noopener noreferrer" size="sm">
          <Group gap={6} wrap="nowrap">
            {youtubeId(url) ? <IconBrandYoutube size={16} /> : <IconExternalLink size={16} />}
            <Text inherit truncate>
              {linkLabel(url)}
            </Text>
          </Group>
        </Anchor>
      ))}
    </Stack>
  );
}

export function LevelBadge({ level }: { level: TechniqueLevel | null | undefined }) {
  const found = levelOf(level);
  if (!found) return null;
  return (
    <Badge size="xs" variant="light" color={found.color} style={{ flexShrink: 0 }}>
      {found.label}
    </Badge>
  );
}
