import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  unwrap,
  type PlanInput,
  type PlannedInput,
  type PlannedUpdate,
  type PlanUpdate,
  type RaceInput,
  type RaceUpdate,
  type SlotInput,
  type SlotUpdate,
} from "./client";

const racesKey = ["races"] as const;
const plansKey = ["plans"] as const;
const plannedKey = ["planned-workouts"] as const;
const scheduleKey = ["schedule"] as const;

export type PlannedFilters = { start?: string; end?: string; plan_id?: string };

function useRefresh(...keys: readonly (readonly string[])[]) {
  const queryClient = useQueryClient();
  return () => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

// --- Races ---------------------------------------------------------------------------------------

export function useRaces() {
  return useQuery({
    queryKey: racesKey,
    queryFn: () => unwrap(api.GET("/api/v1/races")),
  });
}

// Under the races key, so changing the race refreshes it; activities and plan changes show
// when the page is opened again.
export function useRaceBlock(id: string) {
  return useQuery({
    queryKey: [...racesKey, id, "block"],
    queryFn: () =>
      unwrap(api.GET("/api/v1/races/{race_id}/block", { params: { path: { race_id: id } } })),
  });
}

// Plans show their goal race, so race changes refresh plans too.
export function useCreateRace() {
  const onSuccess = useRefresh(racesKey, plansKey);
  return useMutation({
    mutationFn: (body: RaceInput) => unwrap(api.POST("/api/v1/races", { body })),
    onSuccess,
  });
}

export function useUpdateRace() {
  const onSuccess = useRefresh(racesKey, plansKey);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RaceUpdate }) =>
      unwrap(api.PATCH("/api/v1/races/{race_id}", { params: { path: { race_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteRace() {
  const onSuccess = useRefresh(racesKey, plansKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/races/{race_id}", { params: { path: { race_id: id } } })),
    onSuccess,
  });
}

// --- Plans ---------------------------------------------------------------------------------------

export function usePlans() {
  return useQuery({
    queryKey: plansKey,
    queryFn: () => unwrap(api.GET("/api/v1/plans")),
  });
}

export function useCreatePlan() {
  const onSuccess = useRefresh(plansKey);
  return useMutation({
    mutationFn: (body: PlanInput) => unwrap(api.POST("/api/v1/plans", { body })),
    onSuccess,
  });
}

export function useUpdatePlan() {
  const onSuccess = useRefresh(plansKey);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: PlanUpdate }) =>
      unwrap(api.PATCH("/api/v1/plans/{plan_id}", { params: { path: { plan_id: id } }, body })),
    onSuccess,
  });
}

/** Deletes the plan's planned workouts too. */
export function useDeletePlan() {
  const onSuccess = useRefresh(plansKey, plannedKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/plans/{plan_id}", { params: { path: { plan_id: id } } })),
    onSuccess,
  });
}

// --- Planned workouts ----------------------------------------------------------------------------

export function usePlannedWorkouts(filters: PlannedFilters = {}) {
  return useQuery({
    queryKey: [...plannedKey, filters],
    queryFn: () => unwrap(api.GET("/api/v1/planned-workouts", { params: { query: filters } })),
  });
}

// Plans summarise their workouts (dates and count), so these refresh plans too.
export function useCreatePlanned() {
  const onSuccess = useRefresh(plannedKey, plansKey);
  return useMutation({
    mutationFn: (body: PlannedInput[]) => unwrap(api.POST("/api/v1/planned-workouts", { body })),
    onSuccess,
  });
}

export function useUpdatePlanned() {
  const onSuccess = useRefresh(plannedKey, plansKey);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: PlannedUpdate }) =>
      unwrap(
        api.PATCH("/api/v1/planned-workouts/{planned_id}", {
          params: { path: { planned_id: id } },
          body,
        }),
      ),
    onSuccess,
  });
}

export function useDeletePlanned() {
  const onSuccess = useRefresh(plannedKey, plansKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/planned-workouts/{planned_id}", {
          params: { path: { planned_id: id } },
        }),
      ),
    onSuccess,
  });
}

// --- Weekly schedule -----------------------------------------------------------------------------

export function useSchedule() {
  return useQuery({
    queryKey: scheduleKey,
    queryFn: () => unwrap(api.GET("/api/v1/schedule")),
  });
}

export function useCreateSlot() {
  const onSuccess = useRefresh(scheduleKey);
  return useMutation({
    mutationFn: (body: SlotInput) => unwrap(api.POST("/api/v1/schedule", { body })),
    onSuccess,
  });
}

export function useUpdateSlot() {
  const onSuccess = useRefresh(scheduleKey);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: SlotUpdate }) =>
      unwrap(api.PATCH("/api/v1/schedule/{slot_id}", { params: { path: { slot_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteSlot() {
  const onSuccess = useRefresh(scheduleKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/schedule/{slot_id}", { params: { path: { slot_id: id } } })),
    onSuccess,
  });
}
