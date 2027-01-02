import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  unwrap,
  type BagWorkoutInput,
  type CoveredInput,
  type OutlineEntry,
  type SessionPlanInput,
  type TechniqueInput,
  type TechniqueSystemInput,
  type TechniqueUpdate,
} from "./client";

const techniquesKey = ["techniques"] as const;
const plansKey = ["session-plans"] as const;
const coveredKey = ["covered"] as const;
const systemsKey = ["technique-systems"] as const;

function useRefresh(...keys: readonly (readonly string[])[]) {
  const queryClient = useQueryClient();
  return () => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/** The whole library, archived entries too. */
export function useTechniques() {
  return useQuery({
    queryKey: techniquesKey,
    queryFn: () => unwrap(api.GET("/api/v1/techniques")),
  });
}

/** One entry, with the sessions that covered it. */
export function useTechnique(id: string | undefined) {
  return useQuery({
    queryKey: [...techniquesKey, id],
    queryFn: () =>
      unwrap(api.GET("/api/v1/techniques/{technique_id}", { params: { path: { technique_id: id! } } })),
    enabled: Boolean(id),
  });
}

export function useCreateTechnique() {
  const onSuccess = useRefresh(techniquesKey);
  return useMutation({
    mutationFn: (body: TechniqueInput) => unwrap(api.POST("/api/v1/techniques", { body })),
    onSuccess,
  });
}

export function useUpdateTechnique() {
  const onSuccess = useRefresh(techniquesKey);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: TechniqueUpdate }) =>
      unwrap(
        api.PATCH("/api/v1/techniques/{technique_id}", { params: { path: { technique_id: id } }, body }),
      ),
    onSuccess,
  });
}

export function useDeleteTechnique() {
  const onSuccess = useRefresh(techniquesKey, plansKey, coveredKey, systemsKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/techniques/{technique_id}", { params: { path: { technique_id: id } } })),
    onSuccess,
  });
}

export function useAddOutline() {
  const onSuccess = useRefresh(techniquesKey);
  return useMutation({
    mutationFn: (body: { discipline: string; parent_id?: string | null; entries: OutlineEntry[] }) =>
      unwrap(api.POST("/api/v1/techniques/outline", { body })),
    onSuccess,
  });
}

/** What a session covered. */
export function useCovered(activityId: string | undefined) {
  return useQuery({
    queryKey: [...coveredKey, activityId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/activities/{activity_id}/techniques", {
          params: { path: { activity_id: activityId! } },
        }),
      ),
    enabled: Boolean(activityId),
  });
}

export function useSetCovered() {
  const onSuccess = useRefresh(coveredKey, techniquesKey, plansKey, systemsKey);
  return useMutation({
    mutationFn: ({ activityId, body }: { activityId: string; body: CoveredInput[] }) =>
      unwrap(
        api.PUT("/api/v1/activities/{activity_id}/techniques", {
          params: { path: { activity_id: activityId } },
          body,
        }),
      ),
    onSuccess,
  });
}

export function useSessionPlans() {
  return useQuery({
    queryKey: plansKey,
    queryFn: () => unwrap(api.GET("/api/v1/session-plans")),
  });
}

export function useSessionPlan(id: string | undefined) {
  return useQuery({
    queryKey: [...plansKey, id],
    queryFn: () =>
      unwrap(api.GET("/api/v1/session-plans/{plan_id}", { params: { path: { plan_id: id! } } })),
    enabled: Boolean(id),
  });
}

export function useSaveSessionPlan() {
  const onSuccess = useRefresh(plansKey);
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: SessionPlanInput }) =>
      id
        ? unwrap(api.PUT("/api/v1/session-plans/{plan_id}", { params: { path: { plan_id: id } }, body }))
        : unwrap(api.POST("/api/v1/session-plans", { body })),
    onSuccess,
  });
}

export function useDeleteSessionPlan() {
  const onSuccess = useRefresh(plansKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/session-plans/{plan_id}", { params: { path: { plan_id: id } } })),
    onSuccess,
  });
}

/** Systems: chains of techniques to drill, archived ones too. */
export function useTechniqueSystems() {
  return useQuery({
    queryKey: systemsKey,
    queryFn: () => unwrap(api.GET("/api/v1/technique-systems")),
  });
}

export function useSaveTechniqueSystem() {
  const onSuccess = useRefresh(systemsKey);
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: TechniqueSystemInput }) =>
      id
        ? unwrap(api.PUT("/api/v1/technique-systems/{system_id}", { params: { path: { system_id: id } }, body }))
        : unwrap(api.POST("/api/v1/technique-systems", { body })),
    onSuccess,
  });
}

export function useDeleteTechniqueSystem() {
  const onSuccess = useRefresh(systemsKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/technique-systems/{system_id}", { params: { path: { system_id: id } } })),
    onSuccess,
  });
}

const bagKey = ["bag-workouts"] as const;

export function useBagWorkouts() {
  return useQuery({
    queryKey: bagKey,
    queryFn: () => unwrap(api.GET("/api/v1/bag-workouts")),
  });
}

export function useSaveBagWorkout() {
  const onSuccess = useRefresh(bagKey);
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: BagWorkoutInput }) =>
      id
        ? unwrap(api.PUT("/api/v1/bag-workouts/{workout_id}", { params: { path: { workout_id: id } }, body }))
        : unwrap(api.POST("/api/v1/bag-workouts", { body })),
    onSuccess,
  });
}

export function useDeleteBagWorkout() {
  const onSuccess = useRefresh(bagKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/bag-workouts/{workout_id}", { params: { path: { workout_id: id } } })),
    onSuccess,
  });
}
