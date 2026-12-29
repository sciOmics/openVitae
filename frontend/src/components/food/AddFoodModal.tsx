import {
  Alert,
  Button,
  Group,
  Modal,
  NumberInput,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconBarcode } from "@tabler/icons-react";
import { useCallback, useState } from "react";
import type { Food, FoodInput } from "../../api/client";
import { useCoachSettings, useEstimateMeal, useReadFoodLabel } from "../../api/coach";
import {
  useBarcodeLookup,
  useCreateEntry,
  useCreateFood,
  useFoods,
  useRecentFoods,
  useUsdaSearch,
} from "../../api/food";
import { canScan } from "../../lib/barcode";
import { amount, MEALS, type Meal } from "../../lib/food";
import { PhotoButton } from "../coach/PhotoButton";
import { BarcodeScanner } from "./BarcodeScanner";
import { FoodRow } from "./FoodRow";

type Mode = "recent" | "search" | "new" | "quick";

const blank = (value: number | string) => value === "" || value === null;
const grams = (value: number | string) => (blank(value) ? null : Number(value));

/** How many servings of a picked food, then it's logged. */
function Servings({
  food,
  initial,
  saving,
  onAdd,
  onBack,
}: {
  food: Food;
  initial: number;
  saving: boolean;
  onAdd: (servings: number) => void;
  onBack: () => void;
}) {
  const [servings, setServings] = useState<number | string>(initial);
  const count = Number(servings) || 0;
  return (
    <Stack>
      <div>
        <Text fw={500}>{food.name}</Text>
        <Text size="sm" c="dimmed">
          {food.serving}: {amount(food.calories, "kcal")} kcal
          {food.protein_g != null && ` · ${amount(food.protein_g, "g")} g protein`}
        </Text>
      </div>
      <NumberInput
        label="Servings"
        min={0.25}
        max={100}
        step={0.25}
        decimalScale={2}
        value={servings}
        onChange={setServings}
        data-autofocus
      />
      <Text size="sm">{count > 0 && `${amount(food.calories * count, "kcal")} kcal`}</Text>
      <Group>
        <Button onClick={() => onAdd(count)} loading={saving} disabled={count <= 0}>
          Add
        </Button>
        <Button variant="default" onClick={onBack}>
          Back
        </Button>
      </Group>
    </Stack>
  );
}

/** Log something eaten: a recent food, one searched for, a new food, or a quick entry. */
export function AddFoodModal({
  opened,
  date,
  meal: initialMeal,
  onClose,
}: {
  opened: boolean;
  date: string;
  meal: Meal;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title="Add food" size="lg">
      {opened && <AddFood key={`${date}-${initialMeal}`} date={date} initialMeal={initialMeal} onDone={onClose} />}
    </Modal>
  );
}

/** The steps of adding food, in a modal or the quick-log sheet. */
export function AddFood({ date, initialMeal, onDone }: { date: string; initialMeal: Meal; onDone: () => void }) {
  const [meal, setMeal] = useState<Meal>(initialMeal);
  const recent = useRecentFoods();
  const [mode, setMode] = useState<Mode>(recent.data?.length === 0 ? "search" : "recent");
  const [query, setQuery] = useState("");
  const [debounced] = useDebouncedValue(query, 250);
  const found = useFoods(debounced);
  const [picked, setPicked] = useState<{ food: Food; servings: number } | null>(null);
  const create = useCreateEntry();
  const createFood = useCreateFood();
  const [draft, setDraft] = useState({
    name: "",
    brand: "",
    serving: "1 serving",
    calories: "" as number | string,
    protein: "" as number | string,
    carbs: "" as number | string,
    fat: "" as number | string,
    fiber: "" as number | string,
    servingG: null as number | null,
    barcode: "",
    source: "manual" as FoodInput["source"],
  });
  const lookup = useBarcodeLookup();
  const usda = useUsdaSearch();
  const label = useReadFoodLabel();
  const estimate = useEstimateMeal();
  const photos = useCoachSettings().data?.configured;
  const [scanning, setScanning] = useState(false);
  // What the photo should be read with (a meal's), and what was read from one.
  const [photoNote, setPhotoNote] = useState("");
  const [fromPhoto, setFromPhoto] = useState<string | null>(null);
  const error =
    create.error ?? createFood.error ?? lookup.error ?? usda.error ?? label.error ?? estimate.error;
  // Only the latest lookup's message shows.
  const resetLookups = useCallback(() => {
    for (const mutation of [lookup, usda, label, estimate]) mutation.reset();
    setFromPhoto(null);
  }, [lookup, usda, label, estimate]);

  // A food found elsewhere fills the new-food form, to check before saving.
  const fillFrom = useCallback((found: FoodInput) => {
    setDraft({
      name: found.name,
      brand: found.brand ?? "",
      serving: found.serving,
      calories: found.calories,
      protein: found.protein_g ?? "",
      carbs: found.carbs_g ?? "",
      fat: found.fat_g ?? "",
      fiber: found.fiber_g ?? "",
      servingG: found.serving_g ?? null,
      barcode: found.barcode ?? "",
      source: found.source,
    });
    setMode("new");
  }, []);

  // One of your foods goes straight to its servings; one from Open Food Facts fills the form.
  const lookUp = useCallback(
    (barcode: string) => {
      setScanning(false);
      setDraft((d) => ({ ...d, barcode }));
      resetLookups();
      lookup.mutate(barcode, {
        onSuccess: ({ food, found }) => {
          if (food) setPicked({ food, servings: 1 });
          else if (found) fillFrom(found);
        },
      });
    },
    [lookup, resetLookups, fillFrom],
  );

  function readLabel(photo: Blob) {
    resetLookups();
    label.mutate(photo, {
      onSuccess: (found) => {
        fillFrom({ ...found, barcode: draft.barcode || null });
        setFromPhoto("Read from the label by your coach's model: check it before saving.");
      },
    });
  }

  function estimateMeal(photo: Blob) {
    resetLookups();
    estimate.mutate(
      { photo, note: photoNote },
      {
        onSuccess: (meal) => {
          setDraft((d) => ({
            ...d,
            name: meal.name,
            calories: meal.calories,
            protein: meal.protein_g ?? "",
            carbs: meal.carbs_g ?? "",
            fat: meal.fat_g ?? "",
            fiber: meal.fiber_g ?? "",
          }));
          setFromPhoto("Estimated from the photo by your coach's model: adjust it before adding.");
        },
      },
    );
  }

  /** Without a connection, the entry waits on this device and is sent later. */
  function logged({ kept }: { kept: boolean }) {
    if (kept) notifications.show({ message: "Saved on this phone: it's sent once you're back online" });
    onDone();
  }

  function log(food: Food, servings: number) {
    create.mutate(
      {
        entry: { date, meal, food_id: food.id, servings },
        label: `${food.name}: ${amount(food.calories * servings, "kcal")} kcal`,
      },
      { onSuccess: logged },
    );
  }

  function addNew(keep: boolean) {
    const numbers = {
      calories: Number(draft.calories),
      protein_g: grams(draft.protein),
      carbs_g: grams(draft.carbs),
      fat_g: grams(draft.fat),
      fiber_g: grams(draft.fiber),
    };
    if (!keep) {
      create.mutate(
        {
          entry: { date, meal, name: draft.name.trim(), servings: 1, ...numbers },
          label: `${draft.name.trim()}: ${amount(numbers.calories, "kcal")} kcal`,
        },
        { onSuccess: logged },
      );
      return;
    }
    createFood.mutate(
      {
        name: draft.name.trim(),
        brand: draft.brand.trim() || null,
        serving: draft.serving.trim() || "1 serving",
        serving_g: draft.servingG,
        ...numbers,
        barcode: /^\d{6,14}$/.test(draft.barcode) ? draft.barcode : null,
        source: draft.source,
        archived: false,
      },
      { onSuccess: (food) => log(food, 1) },
    );
  }

  if (picked) {
    return (
      <Servings
        food={picked.food}
        initial={picked.servings}
        saving={create.isPending}
        onAdd={(servings) => log(picked.food, servings)}
        onBack={() => setPicked(null)}
      />
    );
  }

  const ready = draft.name.trim() && !blank(draft.calories);
  // The value is read in the handler: the event is gone by the time React applies the update.
  const text = (key: "name" | "brand" | "serving", value: string) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const field = (key: "calories" | "protein" | "carbs" | "fat" | "fiber") => ({
    value: draft[key],
    onChange: (value: number | string) => setDraft((d) => ({ ...d, [key]: value })),
  });

  return (
    <Stack>
      <SegmentedControl
        size="xs"
        data={MEALS.map((m) => ({ value: m.value, label: m.label }))}
        value={meal}
        onChange={(value) => setMeal(value as Meal)}
      />
      <SegmentedControl
        data={[
          { value: "recent", label: "Recent" },
          { value: "search", label: "Search" },
          { value: "new", label: "New food" },
          { value: "quick", label: "Quick" },
        ]}
        value={mode}
        onChange={(value) => {
          setMode(value as Mode);
          setFromPhoto(null);
        }}
      />
      {error && <Alert color="red">{error.message}</Alert>}
      {mode === "recent" &&
        (recent.data?.length ? (
          <Stack gap={0}>
            {recent.data.map((r) => (
              <FoodRow
                key={r.food.id}
                food={r.food}
                note={`${r.times}× lately`}
                onPick={() => setPicked({ food: r.food, servings: r.servings })}
              />
            ))}
          </Stack>
        ) : (
          <Text size="sm" c="dimmed">
            Foods you log show up here for next time.
          </Text>
        ))}
      {mode === "search" && (
        <>
          <TextInput
            placeholder="Search your foods"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            data-autofocus
          />
          <Stack gap={0}>
            {(found.data ?? []).map((food) => (
              <FoodRow
                key={food.id}
                food={food}
                note={food.makes ? "recipe" : undefined}
                onPick={() => setPicked({ food, servings: 1 })}
              />
            ))}
            {found.data?.length === 0 && (
              <Text size="sm" c="dimmed">
                None of your foods match.
              </Text>
            )}
          </Stack>
          {query.trim().length >= 2 && (
            <Button
              variant="subtle"
              size="compact-sm"
              loading={usda.isPending}
              style={{ alignSelf: "flex-start" }}
              onClick={() => {
                resetLookups();
                usda.mutate(query.trim());
              }}
            >
              Search USDA FoodData Central for “{query.trim()}”
            </Button>
          )}
          {usda.data && (
            <Stack gap={0}>
              {usda.data.length === 0 && (
                <Text size="sm" c="dimmed">
                  Nothing there either. Add it as a new food.
                </Text>
              )}
              {usda.data.map((item, i) => (
                <UnstyledButton key={i} onClick={() => fillFrom(item)} py={6} style={{ display: "block", width: "100%" }}>
                  <Group justify="space-between" wrap="nowrap" gap="xs">
                    <Text size="sm" style={{ minWidth: 0 }}>
                      {item.name}
                    </Text>
                    <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                      100 g · {amount(item.calories, "kcal")} kcal
                    </Text>
                  </Group>
                </UnstyledButton>
              ))}
            </Stack>
          )}
        </>
      )}
      {(mode === "new" || mode === "quick") && (
        <Stack gap="xs">
          {mode === "new" && (
            <Group gap="xs" align="flex-end" wrap="nowrap">
              <TextInput
                label="Barcode"
                inputMode="numeric"
                value={draft.barcode}
                onChange={(e) => {
                  const value = e.currentTarget.value.replace(/\D/g, "");
                  setDraft((d) => ({ ...d, barcode: value }));
                }}
                style={{ flex: 1 }}
              />
              <Button
                variant="default"
                loading={lookup.isPending}
                disabled={!/^\d{6,14}$/.test(draft.barcode)}
                onClick={() => lookUp(draft.barcode)}
              >
                Look up
              </Button>
              {canScan() && (
                <Button variant="default" leftSection={<IconBarcode size={16} />} onClick={() => setScanning(true)}>
                  Scan
                </Button>
              )}
            </Group>
          )}
          {mode === "new" && (
            <Text size="xs" c="dimmed" mt={-4}>
              A barcode is looked up in your foods, then in Open Food Facts.
            </Text>
          )}
          {mode === "new" && <PhotoButton label="Read a label" loading={label.isPending} onPhoto={readLabel} />}
          {mode === "quick" && photos && (
            <>
              <TextInput
                placeholder="Anything the photo won't show (optional)"
                aria-label="About the meal"
                value={photoNote}
                onChange={(e) => setPhotoNote(e.currentTarget.value)}
                maxLength={200}
              />
              <PhotoButton label="Estimate from a photo" loading={estimate.isPending} onPhoto={estimateMeal} />
            </>
          )}
          {fromPhoto && (
            <Text size="xs" c="dimmed">
              {fromPhoto}
            </Text>
          )}
          {mode === "new" && draft.source !== "manual" && (
            <Text size="xs" c="dimmed">
              {draft.source === "usda"
                ? "From USDA FoodData Central, per 100 g: check it before saving."
                : "From Open Food Facts: check the numbers against the packet before saving."}
            </Text>
          )}
          <TextInput
            label="Name"
            value={draft.name}
            onChange={(e) => text("name", e.currentTarget.value)}
          />
          {mode === "new" && (
            <SimpleGrid cols={2} spacing="xs">
              <TextInput
                label="Brand"
                value={draft.brand}
                onChange={(e) => text("brand", e.currentTarget.value)}
              />
              <TextInput
                label="Serving"
                description="e.g. 1 cup, 1 bar, 100 g"
                value={draft.serving}
                onChange={(e) => text("serving", e.currentTarget.value)}
              />
            </SimpleGrid>
          )}
          <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="xs">
            <NumberInput label="Calories" suffix=" kcal" min={0} max={10000} {...field("calories")} />
            <NumberInput label="Protein" suffix=" g" min={0} max={2000} decimalScale={1} {...field("protein")} />
            <NumberInput label="Carbs" suffix=" g" min={0} max={2000} decimalScale={1} {...field("carbs")} />
            <NumberInput label="Fat" suffix=" g" min={0} max={2000} decimalScale={1} {...field("fat")} />
            <NumberInput label="Fiber" suffix=" g" min={0} max={2000} decimalScale={1} {...field("fiber")} />
          </SimpleGrid>
          <Text size="xs" c="dimmed">
            {mode === "new"
              ? "Numbers for one serving. The food is kept for next time."
              : "Logged once, without keeping a food."}
          </Text>
          <Group>
            <Button
              onClick={() => addNew(mode === "new")}
              loading={create.isPending || createFood.isPending}
              disabled={!ready}
            >
              {mode === "new" ? "Save and add" : "Add"}
            </Button>
          </Group>
        </Stack>
      )}
      <BarcodeScanner opened={scanning} onCode={lookUp} onClose={() => setScanning(false)} />
    </Stack>
  );
}
