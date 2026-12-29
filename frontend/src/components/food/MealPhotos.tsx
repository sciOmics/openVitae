import { ActionIcon, Alert, Button, FileButton, Group, Image, Loader, Modal, Select, Stack, Text, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCameraPlus, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import {
  photoUrl,
  useAddMealPhoto,
  useDeleteMealPhoto,
  useMoveMealPhoto,
  type MealPhoto,
} from "../../api/mealPhotos";
import { MEALS, type Meal } from "../../lib/food";
import { resizedJpeg } from "../../lib/photos";

/** Take or choose a photo of a meal; it's resized on the phone before it's sent. */
export function AddPhotoButton({ date, meal, label }: { date: string; meal: Meal; label: string }) {
  const add = useAddMealPhoto();
  const [resizing, setResizing] = useState(false);

  async function choose(file: File | null) {
    if (!file) return;
    setResizing(true);
    try {
      const photo = await resizedJpeg(file);
      await add.mutateAsync({ photo, date, meal });
    } catch (error) {
      notifications.show({
        color: "red",
        title: "The photo wasn't saved",
        message: navigator.onLine
          ? error instanceof Error
            ? error.message
            : String(error)
          : "Photos need a connection. Try again once you're back online.",
      });
    } finally {
      setResizing(false);
    }
  }

  const busy = resizing || add.isPending;
  return (
    <FileButton onChange={choose} accept="image/*">
      {(props) => (
        <ActionIcon {...props} variant="subtle" aria-label={`Add a photo of ${label.toLowerCase()}`} disabled={busy}>
          {busy ? <Loader size={14} /> : <IconCameraPlus size={18} />}
        </ActionIcon>
      )}
    </FileButton>
  );
}

/** The meal's photos in a row, newest last; tapping one opens it. */
export function PhotoStrip({ photos, label, onOpen }: { photos: MealPhoto[]; label: string; onOpen: (photo: MealPhoto) => void }) {
  if (!photos.length) return null;
  return (
    <Group gap={6} wrap="nowrap" mb={4} style={{ overflowX: "auto" }} aria-label={`Photos of ${label.toLowerCase()}`} role="group">
      {photos.map((photo, i) => (
        <UnstyledButton key={photo.id} onClick={() => onOpen(photo)} aria-label={`Photo ${i + 1} of ${label.toLowerCase()}`}>
          <Image src={photoUrl(photo)} alt="" w={64} h={64} radius="sm" fit="cover" loading="lazy" style={{ flexShrink: 0 }} />
        </UnstyledButton>
      ))}
    </Group>
  );
}

/** One photo, large, to move to another meal or delete. */
export function PhotoViewer({ photo, onClose }: { photo: MealPhoto | null; onClose: () => void }) {
  const move = useMoveMealPhoto();
  const remove = useDeleteMealPhoto();
  const error = move.error ?? remove.error;
  const meal = MEALS.find((m) => m.value === photo?.meal);
  return (
    <Modal opened={photo !== null} onClose={onClose} title={meal ? `${meal.label} photo` : "Photo"} size="lg">
      {photo && (
        <Stack>
          <Image src={photoUrl(photo)} alt={`Photo of ${meal?.label.toLowerCase() ?? "a meal"}`} radius="sm" />
          <Text size="xs" c="dimmed">
            Added {new Date(photo.created_at + (photo.created_at.endsWith("Z") ? "" : "Z")).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </Text>
          {error && <Alert color="red">{error.message}</Alert>}
          <Group justify="space-between" align="flex-end">
            <Select
              label="Meal"
              data={MEALS.map((m) => ({ value: m.value, label: m.label }))}
              value={photo.meal}
              allowDeselect={false}
              onChange={(value) => value && move.mutate({ id: photo.id, meal: value as Meal }, { onSuccess: onClose })}
              w={160}
            />
            <Button
              color="red"
              variant="light"
              leftSection={<IconTrash size={16} />}
              loading={remove.isPending}
              onClick={() => remove.mutate(photo.id, { onSuccess: onClose })}
            >
              Delete photo
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
