import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type FoodEntryInput, type FoodEntryUpdate, type FoodInput } from "./client";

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

export function useCreateEntry() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (body: FoodEntryInput) => unwrap(api.POST("/api/v1/food-entries", { body })),
    onSuccess,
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
