import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type ActivityInput, type ActivityUpdate } from "./client";

const activitiesKey = ["activities"] as const;
// Gear distances are derived from activities, and activities fulfil planned workouts, so
// activity changes refresh both.
const gearKey = ["gear"] as const;
const plannedKey = ["planned-workouts"] as const;

export type ActivityFilters = { start?: string; end?: string; type?: string };

export function useActivityTypes() {
  return useQuery({
    queryKey: ["activity-types"],
    queryFn: () => unwrap(api.GET("/api/v1/activity-types")),
    staleTime: Infinity, // changes only when you edit your own
  });
}

export function useActivities(filters: ActivityFilters = {}, enabled = true) {
  return useQuery({
    queryKey: [...activitiesKey, filters],
    queryFn: () => unwrap(api.GET("/api/v1/activities", { params: { query: filters } })),
    enabled,
  });
}

export function useActivity(id: string | undefined) {
  return useQuery({
    queryKey: [...activitiesKey, "one", id],
    queryFn: () =>
      unwrap(api.GET("/api/v1/activities/{activity_id}", { params: { path: { activity_id: id! } } })),
    enabled: Boolean(id),
  });
}

function useRefreshAfterChange() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: activitiesKey }),
      queryClient.invalidateQueries({ queryKey: gearKey }),
      queryClient.invalidateQueries({ queryKey: plannedKey }),
    ]);
}

export function useCreateActivity() {
  const refresh = useRefreshAfterChange();
  return useMutation({
    mutationFn: (body: ActivityInput) => unwrap(api.POST("/api/v1/activities", { body })),
    onSuccess: refresh,
  });
}

export function useUpdateActivity() {
  const refresh = useRefreshAfterChange();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ActivityUpdate }) =>
      unwrap(
        api.PATCH("/api/v1/activities/{activity_id}", {
          params: { path: { activity_id: id } },
          body,
        }),
      ),
    onSuccess: refresh,
  });
}

export function useDeleteActivity() {
  const refresh = useRefreshAfterChange();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/activities/{activity_id}", { params: { path: { activity_id: id } } }),
      ),
    onSuccess: refresh,
  });
}
