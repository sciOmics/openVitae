import {
  Alert,
  Button,
  Group,
  Input,
  Modal,
  NumberInput,
  Rating,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import type { FuelInput, FuelProduct } from "../../api/client";
import { useCreateFuel, useDeleteFuel, useUpdateFuel } from "../../api/fuel";
import { FUEL_CATEGORIES } from "../../lib/fuel";

type Values = {
  category: FuelInput["category"];
  brand: string;
  name: string;
  flavor: string;
  serving: string;
  carbs_g: number | string;
  sodium_mg: number | string;
  caffeine_mg: number | string;
  calories: number | string;
  rating: number;
  buy_again: "yes" | "no" | "unsure";
  notes: string;
  archived: boolean;
};

const optional = (value: number | string) => (value === "" ? null : Number(value));
const text = (value: string) => value.trim() || null;

/** Add a product to the fuel library (``product`` null) or edit one. */
export function FuelFormModal({
  opened,
  product,
  onClose,
}: {
  opened: boolean;
  product: FuelProduct | null;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={product ? "Edit fuel" : "Add fuel"}>
      <FuelForm key={product?.id ?? "new"} product={product} onDone={onClose} />
    </Modal>
  );
}

function FuelForm({ product, onDone }: { product: FuelProduct | null; onDone: () => void }) {
  const create = useCreateFuel();
  const update = useUpdateFuel();
  const remove = useDeleteFuel();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      category: product?.category ?? "gel",
      brand: product?.brand ?? "",
      name: product?.name ?? "",
      flavor: product?.flavor ?? "",
      serving: product?.serving ?? "",
      carbs_g: product?.carbs_g ?? "",
      sodium_mg: product?.sodium_mg ?? "",
      caffeine_mg: product?.caffeine_mg ?? "",
      calories: product?.calories ?? "",
      rating: product?.rating ?? 0,
      buy_again: product?.buy_again === true ? "yes" : product?.buy_again === false ? "no" : "unsure",
      notes: product?.notes ?? "",
      archived: product?.archived ?? false,
    },
    validate: { name: (value) => (value.trim() ? null : "Give it a name") },
  });
  const error = create.error ?? update.error ?? remove.error;

  function save(v: Values) {
    const body: FuelInput = {
      category: v.category,
      brand: text(v.brand),
      name: v.name.trim(),
      flavor: text(v.flavor),
      serving: text(v.serving),
      carbs_g: optional(v.carbs_g),
      sodium_mg: optional(v.sodium_mg),
      caffeine_mg: optional(v.caffeine_mg),
      calories: optional(v.calories),
      rating: v.rating || null,
      buy_again: v.buy_again === "unsure" ? null : v.buy_again === "yes",
      notes: text(v.notes),
      archived: v.archived,
    };
    if (product) update.mutate({ id: product.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <Select
          label="Kind"
          data={FUEL_CATEGORIES.map(({ value, label }) => ({ value, label: label.replace(/s$/, "") }))}
          allowDeselect={false}
          {...form.getInputProps("category")}
        />
        <SimpleGrid cols={2}>
          <TextInput label="Brand" {...form.getInputProps("brand")} />
          <TextInput label="Name" placeholder="e.g. Energy gel" {...form.getInputProps("name")} />
        </SimpleGrid>
        <SimpleGrid cols={2}>
          <TextInput label="Flavour" {...form.getInputProps("flavor")} />
          <TextInput label="Serving" placeholder="e.g. 1 gel" {...form.getInputProps("serving")} />
        </SimpleGrid>
        <SimpleGrid cols={2}>
          <NumberInput label="Carbs (g)" min={0} decimalScale={1} {...form.getInputProps("carbs_g")} />
          <NumberInput label="Sodium (mg)" min={0} decimalScale={0} {...form.getInputProps("sodium_mg")} />
          <NumberInput label="Caffeine (mg)" min={0} decimalScale={0} {...form.getInputProps("caffeine_mg")} />
          <NumberInput label="Calories" min={0} decimalScale={0} {...form.getInputProps("calories")} />
        </SimpleGrid>
        <Group justify="space-between" align="flex-end">
          <Input.Wrapper label="Rating">
            <Rating {...form.getInputProps("rating")} />
          </Input.Wrapper>
          <Input.Wrapper label="Buy again?">
            <SegmentedControl
              data={[
                { value: "yes", label: "Yes" },
                { value: "unsure", label: "Unsure" },
                { value: "no", label: "No" },
              ]}
              {...form.getInputProps("buy_again")}
            />
          </Input.Wrapper>
        </Group>
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        {product && (
          <Switch
            label="Archived"
            description="Hidden from the list; kept for the record"
            {...form.getInputProps("archived", { type: "checkbox" })}
          />
        )}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {product &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(product.id, { onSuccess: onDone })}>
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
      </Stack>
    </form>
  );
}
