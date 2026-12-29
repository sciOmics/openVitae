import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type FuelInput, type FuelTakenInput, type FuelUpdate } from "./client";

const fuelKey = ["fuel"] as const;

export function useFuel() {
  return useQuery({
    queryKey: fuelKey,
    queryFn: () => unwrap(api.GET("/api/v1/fuel")),
  });
}

function useRefreshFuel() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: fuelKey });
}

export function useCreateFuel() {
  const onSuccess = useRefreshFuel();
  return useMutation({
    mutationFn: (body: FuelInput) => unwrap(api.POST("/api/v1/fuel", { body })),
    onSuccess,
  });
}

export function useUpdateFuel() {
  const onSuccess = useRefreshFuel();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: FuelUpdate }) =>
      unwrap(api.PATCH("/api/v1/fuel/{product_id}", { params: { path: { product_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteFuel() {
  const onSuccess = useRefreshFuel();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/fuel/{product_id}", { params: { path: { product_id: id } } })),
    onSuccess,
  });
}

const takenKey = (activityId: string) => ["activities", activityId, "fuel"] as const;

/** What was taken during an activity, with totals and how much an hour. */
export function useActivityFuel(activityId: string) {
  return useQuery({
    queryKey: takenKey(activityId),
    queryFn: () =>
      unwrap(api.GET("/api/v1/activities/{activity_id}/fuel", { params: { path: { activity_id: activityId } } })),
  });
}

export function useAddFuelTaken(activityId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: FuelTakenInput) =>
      unwrap(
        api.POST("/api/v1/activities/{activity_id}/fuel", {
          params: { path: { activity_id: activityId } },
          body,
        }),
      ),
    onSuccess: (fuel) => {
      queryClient.setQueryData(takenKey(activityId), fuel);
      // The day's food totals count it.
      return queryClient.invalidateQueries({ queryKey: ["food"] });
    },
  });
}

export function useRemoveFuelTaken(activityId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) =>
      unwrap(
        api.DELETE("/api/v1/activities/{activity_id}/fuel/{item_id}", {
          params: { path: { activity_id: activityId, item_id: itemId } },
        }),
      ),
    onSuccess: (fuel) => {
      queryClient.setQueryData(takenKey(activityId), fuel);
      return queryClient.invalidateQueries({ queryKey: ["food"] });
    },
  });
}
