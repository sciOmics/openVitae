import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  unwrap,
  type FoodEntryInput,
  type FoodEntryUpdate,
  type FoodInput,
  type RecipeInput,
  type SavedMealInput,
} from "./client";
import { sendOrKeep } from "../lib/outbox";
import { useAuthStatus } from "./auth";

// Everything about food sits under one key: any change refreshes the day, the totals and the
// lists of foods together.
const foodKey = ["food"] as const;

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: foodKey });
}

export function useFoods(q: string) {
  return useQuery({
    queryKey: [...foodKey, "foods", q],
    queryFn: () => unwrap(api.GET("/api/v1/foods", { params: { query: { q: q || undefined } } })),
  });
}

export function useRecentFoods() {
  return useQuery({
    queryKey: [...foodKey, "recent"],
    queryFn: () => unwrap(api.GET("/api/v1/foods/recent")),
  });
}

export function useCreateFood() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (body: FoodInput) => unwrap(api.POST("/api/v1/foods", { body })),
    onSuccess,
  });
}

export function useFoodEntries(date: string) {
  return useQuery({
    queryKey: [...foodKey, "entries", date],
    queryFn: () =>
      unwrap(api.GET("/api/v1/food-entries", { params: { query: { start: date, end: date } } })),
  });
}

/** Totals per day, with the targets. */
export function useNutrition(start: string, end: string = start) {
  return useQuery({
    queryKey: [...foodKey, "nutrition", start, end, "supplements"],
    queryFn: () => unwrap(api.GET("/api/v1/nutrition", { params: { query: { start, end } } })),
  });
}

/**
 * Log a food entry: sent now, or kept on this device without a connection and sent once there
 * is one. ``label`` names it in the list of changes waiting to be sent.
 */
export function useCreateEntry() {
  const onSuccess = useRefresh();
  const userId = useAuthStatus().data?.user?.id ?? "";
  return useMutation({
    networkMode: "always", // the outbox takes care of being offline
    mutationFn: ({ entry, label }: { entry: FoodEntryInput; label: string }) => {
      const id = entry.id ?? crypto.randomUUID();
      return sendOrKeep({
        id,
        userId,
        method: "POST",
        path: "/api/v1/food-entries",
        body: { ...entry, id },
        kind: "food-entry",
        label,
        date: entry.date,
        refresh: [[...foodKey]],
      });
    },
    onSuccess: ({ kept }) => (kept ? undefined : onSuccess()),
  });
}

/**
 * Log several entries together (foods picked at once, a saved meal, a meal copied), each sent
 * now or kept on this device like one entry. ``kept`` if any has to wait for a connection.
 */
export function useCreateEntries() {
  const onSuccess = useRefresh();
  const userId = useAuthStatus().data?.user?.id ?? "";
  return useMutation({
    networkMode: "always",
    mutationFn: async (items: { entry: FoodEntryInput; label: string }[]) => {
      let kept = false;
      // One at a time, in order, so they're listed as picked.
      for (const { entry, label } of items) {
        const id = entry.id ?? crypto.randomUUID();
        const result = await sendOrKeep({
          id,
          userId,
          method: "POST",
          path: "/api/v1/food-entries",
          body: { ...entry, id },
          kind: "food-entry",
          label,
          date: entry.date,
          refresh: [[...foodKey]],
        });
        kept ||= result.kept;
      }
      return { kept };
    },
    onSuccess: ({ kept }) => (kept ? undefined : onSuccess()),
  });
}

export function useUpdateEntry() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: FoodEntryUpdate }) =>
      unwrap(api.PATCH("/api/v1/food-entries/{entry_id}", { params: { path: { entry_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteEntry() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/food-entries/{entry_id}", { params: { path: { entry_id: id } } })),
    onSuccess,
  });
}

/** Intake, the watch's estimate of energy burned and the weight trend, a day at a time, with
 * an estimate of what's actually burned. */
export function useEnergyBalance(start: string, end: string) {
  return useQuery({
    queryKey: [...foodKey, "energy", start, end, "measurements"],
    queryFn: () => unwrap(api.GET("/api/v1/nutrition/energy", { params: { query: { start, end } } })),
  });
}

/** One of your foods with this barcode, or else what Open Food Facts knows, to confirm. */
export function useBarcodeLookup() {
  return useMutation({
    mutationFn: (barcode: string) =>
      unwrap(api.GET("/api/v1/foods/barcode/{barcode}", { params: { path: { barcode } } })),
  });
}

/** Generic foods in USDA FoodData Central, per 100 g, to confirm as new foods. */
export function useUsdaSearch() {
  return useMutation({
    mutationFn: (q: string) => unwrap(api.GET("/api/v1/foods/search-usda", { params: { query: { q } } })),
  });
}

/** Recipes, with what's in them. They're among the foods too. */
export function useRecipes() {
  return useQuery({
    queryKey: [...foodKey, "recipes"],
    queryFn: () => unwrap(api.GET("/api/v1/recipes")),
  });
}

/** A new recipe, or a whole recipe saved again. */
export function useSaveRecipe() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: RecipeInput }) =>
      id
        ? unwrap(api.PUT("/api/v1/recipes/{recipe_id}", { params: { path: { recipe_id: id } }, body }))
        : unwrap(api.POST("/api/v1/recipes", { body })),
    onSuccess,
  });
}

export function useDeleteRecipe() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/recipes/{recipe_id}", { params: { path: { recipe_id: id } } })),
    onSuccess,
  });
}

/** Foods often eaten together, to log in one go. */
export function useSavedMeals() {
  return useQuery({
    queryKey: [...foodKey, "saved-meals"],
    queryFn: () => unwrap(api.GET("/api/v1/saved-meals")),
  });
}

export function useSaveMeal() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: SavedMealInput }) =>
      id
        ? unwrap(api.PUT("/api/v1/saved-meals/{meal_id}", { params: { path: { meal_id: id } }, body }))
        : unwrap(api.POST("/api/v1/saved-meals", { body })),
    onSuccess,
  });
}

export function useDeleteSavedMeal() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/saved-meals/{meal_id}", { params: { path: { meal_id: id } } })),
    onSuccess,
  });
}
