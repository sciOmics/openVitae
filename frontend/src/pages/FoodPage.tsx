import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconChevronLeft, IconChevronRight, IconPlus, IconTarget } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import type { FoodEntry, NutritionDay, NutritionTargets } from "../api/client";
import { useAuthStatus } from "../api/auth";
import { useFoodEntries, useNutrition } from "../api/food";
import { useMealPhotos, type MealPhoto } from "../api/mealPhotos";
import { AddFoodModal } from "../components/food/AddFoodModal";
import { AddPhotoButton, PhotoStrip, PhotoViewer } from "../components/food/MealPhotos";
import { EntryModal } from "../components/food/EntryModal";
import { TargetsModal } from "../components/food/TargetsModal";
import { useOutbox } from "../hooks/useOutbox";
import { isWaiting } from "../lib/outbox";
import { addDays, formatDayLabel, todayIso } from "../lib/dates";
import { amount, MEALS, mealCalories, mealNow, servingsLabel, share, type Meal } from "../lib/food";

/** One number against its target: "79.8 of 140 g", with a bar when there's a target. Narrow
 * ones put the label above the numbers. */
function Amount({
  label,
  value,
  target,
  unit,
  stacked = false,
}: {
  label: string;
  value: number;
  target: number | null;
  unit: "kcal" | "g";
  stacked?: boolean;
}) {
  const progress = share(value, target);
  const numbers = (
    <Text size="xs" style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
      <Text span fw={600} size="xs">
        {amount(value, unit)}
      </Text>
      {target ? ` of ${amount(target, unit)}` : ""} {unit}
    </Text>
  );
  return (
    <div>
      {stacked ? (
        <>
          <Text size="xs" c="dimmed">
            {label}
          </Text>
          {numbers}
        </>
      ) : (
        <Group justify="space-between" gap={4} wrap="nowrap">
          <Text size="xs" c="dimmed">
            {label}
          </Text>
          {numbers}
        </Group>
      )}
      {progress !== null && <Progress value={progress} size="sm" mt={4} aria-label={`${label}: ${progress}% of the target`} />}
    </div>
  );
}

function Totals({ day, targets }: { day: NutritionDay; targets: NutritionTargets }) {
  const { total, supplements, fuel } = day;
  return (
    <Card withBorder padding="sm">
      <Stack gap="sm">
        <Amount label="Calories" value={total.calories} target={targets.calories} unit="kcal" />
        <SimpleGrid cols={3} spacing="sm">
          <Amount stacked label="Protein" value={total.protein_g} target={targets.protein_g} unit="g" />
          <Amount stacked label="Carbs" value={total.carbs_g} target={targets.carbs_g} unit="g" />
          <Amount stacked label="Fat" value={total.fat_g} target={targets.fat_g} unit="g" />
        </SimpleGrid>
        {fuel.length > 0 && (
          <Text size="xs" c="dimmed">
            Includes{" "}
            {fuel
              .map((f) => `${f.servings === 1 ? "" : `${amount(f.servings, "g")} × `}${f.name} (${amount(f.calories, "kcal")} kcal)`)
              .join(", ")}
            , taken during activities.
          </Text>
        )}
        {supplements.length > 0 && (
          <Text size="xs" c="dimmed">
            Includes{" "}
            {supplements
              .map((s) => `${amount(s.amount, "g")} ${s.unit} ${s.name} (${amount(s.calories, "kcal")} kcal, ${amount(s.protein_g, "g")} g protein)`)
              .join(", ")}
            , from supplements.
          </Text>
        )}
      </Stack>
    </Card>
  );
}

function MealCard({
  meal,
  label,
  date,
  entries,
  photos,
  onAdd,
  onOpen,
  onOpenPhoto,
}: {
  meal: Meal;
  label: string;
  date: string;
  entries: FoodEntry[];
  photos: MealPhoto[];
  onAdd: () => void;
  onOpen: (entry: FoodEntry) => void;
  onOpenPhoto: (photo: MealPhoto) => void;
}) {
  const these = entries.filter((e) => e.meal === meal);
  const pictured = photos.filter((p) => p.meal === meal);
  const calories = mealCalories(entries, meal);
  return (
    <Card withBorder padding="sm" component="section" aria-label={label}>
      <Group justify="space-between" mb={these.length || pictured.length ? 4 : 0}>
        <Text fw={600}>
          {label}
          {calories > 0 && (
            <Text span c="dimmed" fw={400} size="sm">
              {" "}
              · {amount(calories, "kcal")} kcal
            </Text>
          )}
        </Text>
        <Group gap={4}>
          <AddPhotoButton date={date} meal={meal} label={label} />
          <ActionIcon variant="subtle" aria-label={`Add to ${label.toLowerCase()}`} onClick={onAdd}>
            <IconPlus size={18} />
          </ActionIcon>
        </Group>
      </Group>
      <PhotoStrip photos={pictured} label={label} onOpen={onOpenPhoto} />
      {these.map((entry) => {
        // Entries keep their numbers, not the food's serving: just how many servings.
        const servings = servingsLabel(entry.servings, null);
        return (
          <UnstyledButton key={entry.id} onClick={() => onOpen(entry)} py={4} style={{ display: "block", width: "100%" }}>
            <Group justify="space-between" wrap="nowrap" gap="xs">
              <div style={{ minWidth: 0 }}>
                <Text size="sm" truncate>
                  {entry.name}
                </Text>
                {(servings || entry.protein_g != null) && (
                  <Text size="xs" c="dimmed">
                    {[servings, entry.protein_g != null ? `${amount(entry.protein_g, "g")} g protein` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                )}
              </div>
              <Text size="sm" style={{ flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                {amount(entry.calories, "kcal")}
              </Text>
            </Group>
          </UnstyledButton>
        );
      })}
    </Card>
  );
}

/** What was eaten each day, by meal, against the daily targets. */
export function FoodPage() {
  const [date, setDate] = useState(todayIso());
  const entries = useFoodEntries(date);
  const nutrition = useNutrition(date);
  const [adding, setAdding] = useState<Meal | null>(null);
  const [open, setOpen] = useState<FoodEntry | null>(null);
  const photos = useMealPhotos(date);
  const [viewing, setViewing] = useState<MealPhoto | null>(null);
  const [targeting, setTargeting] = useState(false);
  const today = todayIso();
  const day = nutrition.data?.days[0];
  const error = entries.error ?? nutrition.error;
  // Added without a connection, on this device until they're sent.
  const unsent = useOutbox(useAuthStatus().data?.user?.id).filter(
    (entry) => entry.kind === "food-entry" && entry.date === date && isWaiting(entry),
  );

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Food</Title>
          <Group gap="xs">
            <Button variant="default" leftSection={<IconTarget size={18} />} onClick={() => setTargeting(true)}>
              Targets
            </Button>
            <Button leftSection={<IconPlus size={18} />} onClick={() => setAdding(mealNow())}>
              Add
            </Button>
          </Group>
        </Group>
        <Group justify="space-between" wrap="nowrap">
          <ActionIcon variant="subtle" size="lg" aria-label="The day before" onClick={() => setDate(addDays(date, -1))}>
            <IconChevronLeft size={20} />
          </ActionIcon>
          <Text fw={600}>{formatDayLabel(date)}</Text>
          <ActionIcon
            variant="subtle"
            size="lg"
            aria-label="The day after"
            disabled={date >= today}
            onClick={() => setDate(addDays(date, 1))}
          >
            <IconChevronRight size={20} />
          </ActionIcon>
        </Group>
        {error && <Alert color="red">{error.message}</Alert>}
        {!entries.data || !day || !nutrition.data ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : (
          <>
            <Totals day={day} targets={nutrition.data.targets} />
            <Group justify="space-between" gap="xs">
              <Anchor component={Link} to="/food/recipes" size="sm">
                Recipes
              </Anchor>
              <Anchor component={Link} to="/food/balance" size="sm">
                Energy balance: eaten, burned and your weight
              </Anchor>
            </Group>
            {MEALS.map((m) => (
              <MealCard
                key={m.value}
                meal={m.value}
                label={m.label}
                date={date}
                entries={entries.data}
                photos={photos.data ?? []}
                onAdd={() => setAdding(m.value)}
                onOpen={setOpen}
                onOpenPhoto={setViewing}
              />
            ))}
          </>
        )}
        {unsent.length > 0 && (
          <Card withBorder padding="sm">
            <Text fw={600} size="sm">
              Waiting to be sent
            </Text>
            {unsent.map((entry) => (
              <Text key={entry.id} size="sm">
                {entry.label}
              </Text>
            ))}
            <Text size="xs" c="dimmed" mt={4}>
              Added without a connection: they count in the totals once they're sent.
            </Text>
          </Card>
        )}
      </Stack>
      <AddFoodModal opened={adding !== null} date={date} meal={adding ?? "snack"} onClose={() => setAdding(null)} />
      <EntryModal entry={open} onClose={() => setOpen(null)} />
      <PhotoViewer photo={viewing} onClose={() => setViewing(null)} />
      {nutrition.data && (
        <TargetsModal
          key={JSON.stringify(nutrition.data.targets)}
          opened={targeting}
          targets={nutrition.data.targets}
          onClose={() => setTargeting(false)}
        />
      )}
    </Container>
  );
}
