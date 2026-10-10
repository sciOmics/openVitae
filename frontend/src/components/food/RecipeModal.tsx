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
  Textarea,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { Food, Recipe } from "../../api/client";
import { useDeleteRecipe, useFoods, useSaveRecipe } from "../../api/food";
import { amount } from "../../lib/food";
import {
  addUp,
  amountLabel,
  fromFood,
  fromIngredient,
  ingredientNumbers,
  quickIngredient,
  toInput,
  type DraftIngredient,
  type Numbers,
} from "../../lib/recipes";
import { FoodRow } from "./FoodRow";

type View =
  | { kind: "recipe" }
  | { kind: "pick" }
  | { kind: "quick" }
  | { kind: "amount"; item: DraftIngredient; isNew: boolean };

/** "192 kcal · 11.3 g protein · 27.6 g carbs · 4.7 g fat", leaving out what isn't known. Each
 * part keeps to one line. */
function summary(numbers: Numbers): string {
  return [
    `${amount(numbers.calories ?? 0, "kcal")} kcal`,
    numbers.protein_g != null && `${amount(numbers.protein_g, "g")} g protein`,
    numbers.carbs_g != null && `${amount(numbers.carbs_g, "g")} g carbs`,
    numbers.fat_g != null && `${amount(numbers.fat_g, "g")} g fat`,
    numbers.fiber_g != null && `${amount(numbers.fiber_g, "g")} g fiber`,
  ]
    .filter((part) => typeof part === "string")
    .map((part) => part.replaceAll(" ", " "))
    .join(" · ");
}

/** Make a recipe, or change one: what's in it, and how many servings it makes. */
export function RecipeModal({
  opened,
  recipe,
  onClose,
}: {
  opened: boolean;
  recipe: Recipe | null;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={recipe ? recipe.name : "New recipe"} size="lg">
      {opened && <Editor key={recipe?.id ?? "new"} recipe={recipe} onDone={onClose} />}
    </Modal>
  );
}

function Editor({ recipe, onDone }: { recipe: Recipe | null; onDone: () => void }) {
  const save = useSaveRecipe();
  const remove = useDeleteRecipe();
  const [name, setName] = useState(recipe?.name ?? "");
  const [serving, setServing] = useState(recipe?.serving ?? "1 serving");
  const [makes, setMakes] = useState<number | string>(recipe?.makes ?? 4);
  const [notes, setNotes] = useState(recipe?.notes ?? "");
  const [items, setItems] = useState<DraftIngredient[]>(() => recipe?.ingredients.map(fromIngredient) ?? []);
  const [view, setView] = useState<View>({ kind: "recipe" });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const count = Number(makes) || 0;
  const totals = addUp(items, count);
  const error = save.error ?? remove.error;

  // A new ingredient goes at the end; a changed one stays where it was.
  function put(item: DraftIngredient) {
    setItems((list) =>
      list.some((i) => i.key === item.key) ? list.map((i) => (i.key === item.key ? item : i)) : [...list, item],
    );
    setView({ kind: "recipe" });
  }

  if (view.kind === "pick") {
    return (
      <PickStep
        recipeId={recipe?.id ?? null}
        onPick={(food) => setView({ kind: "amount", item: fromFood(food), isNew: true })}
        onQuick={() => setView({ kind: "quick" })}
        onBack={() => setView({ kind: "recipe" })}
      />
    );
  }
  if (view.kind === "quick") {
    return <QuickStep onAdd={put} onBack={() => setView({ kind: "pick" })} />;
  }
  if (view.kind === "amount") {
    const { item, isNew } = view;
    return (
      <AmountStep
        item={item}
        isNew={isNew}
        onSave={put}
        onRemove={() => {
          setItems((list) => list.filter((i) => i.key !== item.key));
          setView({ kind: "recipe" });
        }}
        onBack={() => setView({ kind: isNew ? "pick" : "recipe" })}
      />
    );
  }

  const ready = name.trim() !== "" && count > 0 && items.length > 0;
  return (
    <Stack>
      {error && <Alert color="red">{error.message}</Alert>}
      <TextInput label="Name" value={name} onChange={(e) => setName(e.currentTarget.value)} />
      <SimpleGrid cols={2} spacing="xs">
        <NumberInput
          label="Makes"
          suffix=" servings"
          min={0.25}
          max={200}
          step={1}
          decimalScale={2}
          value={makes}
          onChange={setMakes}
        />
        <TextInput
          label="A serving"
          placeholder="1 serving"
          value={serving}
          onChange={(e) => setServing(e.currentTarget.value)}
        />
      </SimpleGrid>
      <div>
        <Group justify="space-between" mb={4}>
          <Text size="sm" fw={500}>
            Ingredients
          </Text>
          <Button
            variant="subtle"
            size="compact-sm"
            leftSection={<IconPlus size={14} />}
            onClick={() => setView({ kind: "pick" })}
          >
            Add ingredient
          </Button>
        </Group>
        {items.length === 0 ? (
          <Text size="sm" c="dimmed">
            From your foods, or anything else with its calories.
          </Text>
        ) : (
          items.map((item) => (
            <IngredientRow key={item.key} item={item} onOpen={() => setView({ kind: "amount", item, isNew: false })} />
          ))
        )}
      </div>
      {items.length > 0 && count > 0 && (
        <Stack gap={2}>
          <Text size="sm">
            <Text span size="sm" fw={500}>
              A serving{serving.trim() ? ` (${serving.trim()})` : ""}:
            </Text>{" "}
            {summary(totals.serving)}
          </Text>
          <Text size="xs" c="dimmed">
            The whole recipe: {summary(totals.whole)}
          </Text>
        </Stack>
      )}
      <Textarea label="Notes" autosize minRows={2} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
      <Group>
        <Button
          loading={save.isPending}
          disabled={!ready}
          onClick={() =>
            save.mutate(
              {
                id: recipe?.id ?? null,
                body: {
                  name: name.trim(),
                  serving: serving.trim() || "1 serving",
                  makes: count,
                  notes: notes.trim() || null,
                  archived: recipe?.archived ?? false,
                  ingredients: items.map(toInput),
                },
              },
              { onSuccess: onDone },
            )
          }
        >
          Save
        </Button>
        {recipe &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(recipe.id, { onSuccess: onDone })}>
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
      </Group>
      <Text size="xs" c="dimmed">
        A serving&apos;s numbers follow the foods in it when you change them; what&apos;s already logged keeps
        its numbers.
      </Text>
    </Stack>
  );
}

function IngredientRow({ item, onOpen }: { item: DraftIngredient; onOpen: () => void }) {
  const label = amountLabel(item);
  return (
    <UnstyledButton onClick={onOpen} py={4} style={{ display: "block", width: "100%" }}>
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" truncate>
            {item.name}
          </Text>
          {label && (
            <Text size="xs" c="dimmed">
              {label}
            </Text>
          )}
        </div>
        <Text size="sm" style={{ flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
          {amount(ingredientNumbers(item).calories ?? 0, "kcal")} kcal
        </Text>
      </Group>
    </UnstyledButton>
  );
}

/** One of your foods to put in (not the recipe itself), or something else. */
function PickStep({
  recipeId,
  onPick,
  onQuick,
  onBack,
}: {
  recipeId: string | null;
  onPick: (food: Food) => void;
  onQuick: () => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const [debounced] = useDebouncedValue(query, 250);
  const found = useFoods(debounced);
  const foods = (found.data ?? []).filter((f) => f.id !== recipeId);
  return (
    <Stack>
      <TextInput
        placeholder="Search your foods"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        data-autofocus
      />
      <Stack gap={0}>
        {foods.map((food) => (
          <FoodRow key={food.id} food={food} note={food.makes ? "recipe" : undefined} onPick={() => onPick(food)} />
        ))}
        {found.data && foods.length === 0 && (
          <Text size="sm" c="dimmed">
            None of your foods match. Add it as something else, or as a new food when you log food.
          </Text>
        )}
      </Stack>
      <Group>
        <Button variant="default" onClick={onQuick}>
          Something else
        </Button>
        <Button variant="subtle" onClick={onBack}>
          Back
        </Button>
      </Group>
    </Stack>
  );
}

const blank = (value: number | string) => value === "";

/** Something that isn't one of your foods: its name and the numbers for the amount used. */
function QuickStep({ onAdd, onBack }: { onAdd: (item: DraftIngredient) => void; onBack: () => void }) {
  const [name, setName] = useState("");
  const [values, setValues] = useState({
    calories: "" as number | string,
    protein_g: "" as number | string,
    carbs_g: "" as number | string,
    fat_g: "" as number | string,
  });
  const field = (key: keyof typeof values) => ({
    value: values[key],
    onChange: (value: number | string) => setValues((v) => ({ ...v, [key]: value })),
  });
  const number = (value: number | string) => (blank(value) ? null : Number(value));
  return (
    <Stack>
      <TextInput label="Name" value={name} onChange={(e) => setName(e.currentTarget.value)} data-autofocus />
      <SimpleGrid cols={2} spacing="xs">
        <NumberInput label="Calories" suffix=" kcal" min={0} max={100000} {...field("calories")} />
        <NumberInput label="Protein" suffix=" g" min={0} max={20000} decimalScale={1} {...field("protein_g")} />
        <NumberInput label="Carbs" suffix=" g" min={0} max={20000} decimalScale={1} {...field("carbs_g")} />
        <NumberInput label="Fat" suffix=" g" min={0} max={20000} decimalScale={1} {...field("fat_g")} />
      </SimpleGrid>
      <Text size="xs" c="dimmed">
        The numbers for as much as goes in the recipe.
      </Text>
      <Group>
        <Button
          disabled={!name.trim() || blank(values.calories)}
          onClick={() =>
            onAdd(
              quickIngredient(name.trim(), {
                calories: Number(values.calories),
                protein_g: number(values.protein_g),
                carbs_g: number(values.carbs_g),
                fat_g: number(values.fat_g),
                fiber_g: null,
              }),
            )
          }
        >
          Add
        </Button>
        <Button variant="default" onClick={onBack}>
          Back
        </Button>
      </Group>
    </Stack>
  );
}

/** How much goes in: servings of the food, or grams when its serving's weight is known. */
function AmountStep({
  item,
  isNew,
  onSave,
  onRemove,
  onBack,
}: {
  item: DraftIngredient;
  isNew: boolean;
  onSave: (item: DraftIngredient) => void;
  onRemove: () => void;
  onBack: () => void;
}) {
  const grams = item.servingG;
  const [unit, setUnit] = useState<"servings" | "g">("servings");
  const [quantity, setQuantity] = useState<number | string>(item.servings);
  const servings = unit === "g" && grams ? Number(quantity) / grams : Number(quantity);
  const valid = Number.isFinite(servings) && servings > 0 && servings <= 1000;
  const changed = { ...item, servings };

  function switchTo(next: "servings" | "g") {
    if (!grams || next === unit) return;
    const value = Number(quantity) || 0;
    setQuantity(next === "g" ? Math.round(value * grams) : Number((value / grams).toFixed(2)));
    setUnit(next);
  }

  return (
    <Stack>
      <div>
        <Text fw={500}>{item.name}</Text>
        {item.serving && (
          <Text size="sm" c="dimmed">
            A serving: {item.serving}
            {grams ? ` (${amount(grams, "g")} g)` : ""}
          </Text>
        )}
      </div>
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <NumberInput
          label={unit === "g" ? "Grams" : "Servings"}
          min={0}
          max={unit === "g" && grams ? 1000 * grams : 1000}
          step={unit === "g" ? 10 : 0.25}
          decimalScale={2}
          value={quantity}
          onChange={setQuantity}
          data-autofocus
          style={{ flex: 1 }}
        />
        {grams ? (
          <SegmentedControl
            data={[
              { value: "servings", label: "Servings" },
              { value: "g", label: "Grams" },
            ]}
            value={unit}
            onChange={(value) => switchTo(value as "servings" | "g")}
          />
        ) : null}
      </Group>
      <Text size="sm">{valid && summary(ingredientNumbers(changed))}</Text>
      <Group>
        <Button disabled={!valid} onClick={() => onSave(changed)}>
          {isNew ? "Add" : "Done"}
        </Button>
        <Button variant="default" onClick={onBack}>
          Back
        </Button>
        {!isNew && (
          <Button variant="subtle" color="red" onClick={onRemove}>
            Remove
          </Button>
        )}
      </Group>
    </Stack>
  );
}
