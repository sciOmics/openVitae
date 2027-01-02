import {
  ActionIcon,
  Alert,
  Autocomplete,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Menu,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconArrowDown,
  IconArrowUp,
  IconCopy,
  IconDots,
  IconNote,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import type { Exercise, TemplateInput, WorkoutTemplate } from "../api/client";
import { useDeleteTemplate, useSaveTemplate, useTemplates, useUpNext } from "../api/strength";
import { ExercisePicker } from "../components/strength/ExercisePicker";
import { SetFields } from "../components/strength/SetFields";
import { useUnits } from "../hooks/useUnits";
import { setUnit, valuesFromApi, valuesToApi, type SetValues } from "../lib/sets";
import type { MassUnit } from "../lib/units";

const WORKOUT_TYPES = [
  { value: "strength", label: "Strength training" },
  { value: "mobility", label: "Mobility and stretching" },
  { value: "rehab", label: "Rehab exercises" },
  { value: "yoga", label: "Yoga" },
];

type Line = {
  key: string;
  // The saved line's id, sent back so its "last time" history stays linked.
  id: string | null;
  exercise: Exercise;
  implements: number;
  values: SetValues;
  // Shown while doing it: a cue, how to set up, a link to a video.
  note: string;
  // Its note field is open (it is whenever there's a note).
  noting?: boolean;
};

function linesFrom(template: WorkoutTemplate | undefined, profileUnit: MassUnit): Line[] {
  return (template?.items ?? []).map((item) => ({
    key: item.id,
    id: item.id,
    exercise: item.exercise,
    implements: item.implements ?? item.exercise.implements,
    values: valuesFromApi(item, setUnit(item.load_unit, item.exercise, profileUnit)),
    note: item.notes ?? "",
  }));
}

export function TemplateEditorPage() {
  const { templateId } = useParams();
  const templates = useTemplates();
  const units = useUnits();

  if (!templates.data || !units.ready) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const template = templates.data.find((t) => t.id === templateId);
  if (templateId && !template) return <Alert color="red">Template not found.</Alert>;
  return (
    <TemplateEditor
      key={templateId ?? "new"}
      template={template}
      groups={[...new Set(templates.data.map((t) => t.rotation_group).filter(Boolean))] as string[]}
      profileUnit={units.lifting}
    />
  );
}

function TemplateEditor({
  template,
  groups,
  profileUnit,
}: {
  template: WorkoutTemplate | undefined;
  groups: string[];
  profileUnit: MassUnit;
}) {
  const navigate = useNavigate();
  const suggest = useUpNext().on;
  const save = useSaveTemplate();
  const remove = useDeleteTemplate();
  const [name, setName] = useState(template?.name ?? "");
  const [activityType, setActivityType] = useState(template?.activity_type ?? "strength");
  const [group, setGroup] = useState(template?.rotation_group ?? "");
  const [notes, setNotes] = useState(template?.notes ?? "");
  const [lines, setLines] = useState<Line[]>(() => linesFrom(template, profileUnit));
  const [picking, setPicking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  function addLine(exercise: Exercise) {
    setLines((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        id: null,
        exercise,
        implements: exercise.implements,
        values: valuesFromApi({}, setUnit(null, exercise, profileUnit)),
        note: "",
      },
    ]);
  }

  function move(index: number, by: number) {
    setLines((current) => {
      const next = [...current];
      const [line] = next.splice(index, 1);
      next.splice(index + by, 0, line);
      return next;
    });
  }

  function duplicate(index: number) {
    setLines((current) => {
      const copy = { ...current[index], key: crypto.randomUUID(), id: null };
      return [...current.slice(0, index + 1), copy, ...current.slice(index + 1)];
    });
  }

  function change(index: number, changes: Partial<Line>) {
    setLines((current) => current.map((l, i) => (i === index ? { ...l, ...changes } : l)));
  }

  function submit() {
    if (!name.trim()) {
      setNameError("Give the template a name");
      return;
    }
    const body: TemplateInput = {
      name: name.trim(),
      activity_type: activityType,
      rotation_group: group.trim() || null,
      notes: notes.trim() || null,
      archived: false,
      items: lines.map((line) => ({
        id: line.id,
        exercise_id: line.exercise.id,
        implements: line.exercise.load === "weight" ? line.implements : null,
        ...valuesToApi(line.values, line.exercise),
        notes: line.note.trim() || null,
      })),
    };
    save.mutate(
      { id: template?.id, body },
      {
        onSuccess: (saved) => {
          notifications.show({ message: `${saved.name} saved` });
          navigate("/workouts");
        },
      },
    );
  }

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>{template ? "Edit template" : "New template"}</Title>
        {(save.error ?? remove.error) && (
          <Alert color="red">{(save.error ?? remove.error)!.message}</Alert>
        )}
        <TextInput
          label="Name"
          placeholder="e.g. Upper A"
          value={name}
          error={nameError}
          onChange={(event) => {
            setName(event.currentTarget.value);
            setNameError(null);
          }}
        />
        <SimpleGrid cols={2}>
          <Select
            label="Type"
            data={WORKOUT_TYPES}
            value={activityType}
            onChange={(value) => value && setActivityType(value)}
            allowDeselect={false}
          />
          <Autocomplete
            label="Rotation group"
            placeholder="e.g. Upper"
            data={groups}
            value={group}
            onChange={setGroup}
          />
        </SimpleGrid>
        <Text size="xs" c="dimmed" mt={-8}>
          {suggest
            ? "Templates in the same rotation group take turns: the one done least recently is suggested next."
            : "Templates in the same rotation group can take turns in your weekly plan, or be suggested next if you turn that on in Settings → Workouts."}
        </Text>

        <Title order={4} mt="sm">
          Sets, in order
        </Title>
        {lines.length === 0 && (
          <Text size="sm" c="dimmed">
            Add exercises in the order you do them. Each line is one set; add an exercise again
            for another set, e.g. a lighter then a heavier squat. A line can have a note, such as
            how to set up or a link to a video, shown while you do it.
          </Text>
        )}
        {lines.map((line, index) => (
          <Card key={line.key} withBorder padding="sm">
            <Group justify="space-between" wrap="nowrap" mb={6}>
              <Text fw={500} truncate>
                {index + 1}. {line.exercise.name}
              </Text>
              <Menu position="bottom-end">
                <Menu.Target>
                  <ActionIcon variant="subtle" aria-label={`Options for line ${index + 1}`}>
                    <IconDots size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item
                    leftSection={<IconArrowUp size={16} />}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    Move up
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<IconArrowDown size={16} />}
                    disabled={index === lines.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    Move down
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<IconNote size={16} />}
                    disabled={line.noting || Boolean(line.note)}
                    onClick={() => change(index, { noting: true })}
                  >
                    Add a note
                  </Menu.Item>
                  <Menu.Item leftSection={<IconCopy size={16} />} onClick={() => duplicate(index)}>
                    Duplicate
                  </Menu.Item>
                  <Menu.Item
                    color="red"
                    leftSection={<IconTrash size={16} />}
                    onClick={() => setLines((current) => current.filter((_, i) => i !== index))}
                  >
                    Remove
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </Group>
            <SetFields
              shape={line.exercise}
              implements={line.implements}
              values={line.values}
              onChange={(values) => change(index, { values })}
            />
            {(line.noting || line.note) && (
              <Textarea
                mt="xs"
                label="Note"
                description="Shown while you do it"
                placeholder="How to set up, a cue, or a link to a video"
                autosize
                minRows={1}
                maxLength={500}
                autoFocus={line.noting && !line.note}
                value={line.note}
                onChange={(event) => change(index, { note: event.currentTarget.value })}
              />
            )}
          </Card>
        ))}
        <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setPicking(true)}>
          Add exercise
        </Button>

        <Textarea
          label="Notes"
          autosize
          minRows={1}
          value={notes}
          onChange={(event) => setNotes(event.currentTarget.value)}
        />

        <Group justify="space-between">
          {template &&
            (confirmDelete ? (
              <Group gap="xs">
                <Button
                  color="red"
                  loading={remove.isPending}
                  onClick={() =>
                    remove.mutate(template.id, {
                      onSuccess: () => {
                        notifications.show({ message: `${template.name} deleted` });
                        navigate("/workouts");
                      },
                    })
                  }
                >
                  Delete it
                </Button>
                <Button variant="default" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </Group>
            ) : (
              <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            ))}
          <Group gap="xs" ml="auto">
            <Button variant="default" onClick={() => navigate("/workouts")}>
              Cancel
            </Button>
            <Button onClick={submit} loading={save.isPending}>
              Save
            </Button>
          </Group>
        </Group>
        {template && (
          <Text size="xs" c="dimmed">
            Deleting a template keeps the workouts you logged with it.
          </Text>
        )}
      </Stack>

      <ExercisePicker
        opened={picking}
        profileUnit={profileUnit}
        onClose={() => setPicking(false)}
        onPick={addLine}
      />
    </Container>
  );
}
