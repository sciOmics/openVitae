import { Button, Group, Text } from "@mantine/core";
import { IconCamera } from "@tabler/icons-react";
import { useRef } from "react";
import { useCoachSettings } from "../../api/coach";
import { shrinkPhoto } from "../../lib/photo";
import { useFeatures } from "../../lib/features";

/** Take a photo (or pick one) for the coach's model to read. Only there once the coach is set
 * up, and it says where the photo goes. */
export function PhotoButton({
  label,
  loading,
  onPhoto,
}: {
  label: string;
  loading: boolean;
  onPhoto: (photo: Blob) => void;
}) {
  const coach = useCoachSettings();
  const input = useRef<HTMLInputElement>(null);
  const { on } = useFeatures();
  if (!coach.data?.configured || !on("coach")) return null;
  return (
    <Group gap="xs" wrap="nowrap">
      <Button
        variant="default"
        leftSection={<IconCamera size={16} />}
        loading={loading}
        onClick={() => input.current?.click()}
        style={{ flexShrink: 0 }}
      >
        {label}
      </Button>
      <Text size="xs" c="dimmed">
        The photo goes to {coach.data.model}, and isn&apos;t kept.
      </Text>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={async (e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = ""; // the same photo can be picked again
          if (file) onPhoto(await shrinkPhoto(file));
        }}
      />
    </Group>
  );
}
