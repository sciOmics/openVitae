import { Alert, Button, Card, Center, Container, Group, Loader, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { Recipe } from "../api/client";
import { useRecipes } from "../api/food";
import { BackLink } from "../components/BackLink";
import { RecipeModal } from "../components/food/RecipeModal";
import { amount } from "../lib/food";

/** Recipes: foods made of your foods, logged by the serving like any other. */
export function RecipesPage() {
  const recipes = useRecipes();
  const [open, setOpen] = useState<{ recipe: Recipe | null } | null>(null);

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/food" label="Food" />
        <Group justify="space-between">
          <Title order={2}>Recipes</Title>
          <Button leftSection={<IconPlus size={18} />} onClick={() => setOpen({ recipe: null })}>
            New recipe
          </Button>
        </Group>
        {recipes.isError && <Alert color="red">{recipes.error.message}</Alert>}
        {!recipes.data ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : recipes.data.length === 0 ? (
          <Text size="sm" c="dimmed">
            No recipes yet. A recipe adds up its ingredients from your foods, and how many servings it
            makes gives the numbers for one.
          </Text>
        ) : (
          <Stack gap="xs">
            {recipes.data.map((recipe) => (
              <Card key={recipe.id} withBorder padding={0}>
                <UnstyledButton onClick={() => setOpen({ recipe })} p="sm" style={{ display: "block", width: "100%" }}>
                  <Group justify="space-between" wrap="nowrap" gap="xs">
                    <div style={{ minWidth: 0 }}>
                      <Text fw={500} truncate>
                        {recipe.name}
                      </Text>
                      <Text size="xs" c="dimmed">
                        Makes {amount(recipe.makes, "g")} · {recipe.ingredients.length}{" "}
                        {recipe.ingredients.length === 1 ? "ingredient" : "ingredients"}
                      </Text>
                    </div>
                    <Text size="sm" style={{ flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                      {amount(recipe.calories, "kcal")} kcal
                      <Text span size="xs" c="dimmed">
                        {" "}
                        / {recipe.serving}
                      </Text>
                    </Text>
                  </Group>
                </UnstyledButton>
              </Card>
            ))}
          </Stack>
        )}
        <Text size="xs" c="dimmed">
          Recipes are among your foods when you add food, logged by the serving.
        </Text>
      </Stack>
      <RecipeModal opened={open !== null} recipe={open?.recipe ?? null} onClose={() => setOpen(null)} />
    </Container>
  );
}
