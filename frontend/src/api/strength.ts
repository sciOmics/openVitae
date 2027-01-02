import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useProfile } from "./profile";
import {
  api,
  unwrap,
  type ExerciseInput,
  type ExerciseUpdate,
  type SetInput,
  type TemplateInput,
  type WorkoutInput,
} from "./client";

const exercisesKey = ["exercises"] as const;
const templatesKey = ["templates"] as const;
const workoutsKey = ["workouts"] as const;
// Saving a workout changes the activity list, gear totals, template "up next" and the plan.
const affectedByWorkouts = [
  ["activities"],
  ["gear"],
  ["planned-workouts"],
  templatesKey,
  workoutsKey,
] as const;

export function useExercises() {
  return useQuery({
    queryKey: exercisesKey,
    queryFn: () => unwrap(api.GET("/api/v1/exercises")),
  });
}

function useRefresh(...keys: readonly (readonly string[])[]) {
  const queryClient = useQueryClient();
  return () => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useCreateExercise() {
  const onSuccess = useRefresh(exercisesKey);
  return useMutation({
    mutationFn: (body: ExerciseInput) => unwrap(api.POST("/api/v1/exercises", { body })),
    onSuccess,
  });
}

export function useUpdateExercise() {
  // Templates embed exercise details, so they refresh too.
  const onSuccess = useRefresh(exercisesKey, templatesKey);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ExerciseUpdate }) =>
      unwrap(
        api.PATCH("/api/v1/exercises/{exercise_id}", {
          params: { path: { exercise_id: id } },
          body,
        }),
      ),
    onSuccess,
  });
}

export function useDeleteExercise() {
  const onSuccess = useRefresh(exercisesKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/exercises/{exercise_id}", { params: { path: { exercise_id: id } } }),
      ),
    onSuccess,
  });
}

/** All templates with their lines, kept for starting a workout without a connection. */
export function useTemplates() {
  return useQuery({
    queryKey: templatesKey,
    queryFn: () => unwrap(api.GET("/api/v1/templates")),
  });
}

/** Whether the next workout is suggested (Settings → Workouts), and if so which: the least
 * recently done template of a rotation group. */
export function useUpNext() {
  const templates = useTemplates();
  const profile = useProfile();
  const on = profile.data?.suggest_next ?? false;
  return { on, template: on ? templates.data?.find((t) => t.up_next && !t.archived) : undefined };
}

export function useSaveTemplate() {
  const onSuccess = useRefresh(templatesKey);
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: TemplateInput }) =>
      id
        ? unwrap(
            api.PUT("/api/v1/templates/{template_id}", {
              params: { path: { template_id: id } },
              body,
            }),
          )
        : unwrap(api.POST("/api/v1/templates", { body })),
    onSuccess,
  });
}

export function useDeleteTemplate() {
  const onSuccess = useRefresh(templatesKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/templates/{template_id}", { params: { path: { template_id: id } } }),
      ),
    onSuccess,
  });
}

/** Starting values for a template's lines; fetched when a workout starts. */
/** What was done last time, to pre-fill a workout. Gives up after a few seconds, so a weak
 * connection at the gym falls back to the template's own targets instead of keeping you waiting. */
export function fetchPrefill(templateId: string) {
  return unwrap(
    api.GET("/api/v1/templates/{template_id}/prefill", {
      params: { path: { template_id: templateId } },
      signal: AbortSignal.timeout(5000),
    }),
  );
}

export function useWorkout(activityId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [...workoutsKey, activityId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/workouts/{activity_id}", {
          params: { path: { activity_id: activityId! } },
        }),
      ),
    enabled: Boolean(activityId) && enabled,
  });
}

export function useSaveWorkout() {
  const onSuccess = useRefresh(...affectedByWorkouts);
  return useMutation({
    mutationFn: (body: WorkoutInput) => unwrap(api.POST("/api/v1/workouts", { body })),
    onSuccess,
  });
}

export function useReplaceSets() {
  const onSuccess = useRefresh(...affectedByWorkouts);
  return useMutation({
    mutationFn: ({ activityId, sets }: { activityId: string; sets: SetInput[] }) =>
      unwrap(
        api.PUT("/api/v1/workouts/{activity_id}/sets", {
          params: { path: { activity_id: activityId } },
          body: sets,
        }),
      ),
    onSuccess,
  });
}

/** Every workout that included an exercise, summarised, with its records. */
export function useExerciseProgress(exerciseId: string | undefined) {
  return useQuery({
    // Under the workouts key, so saving or correcting a workout refreshes it.
    queryKey: [...workoutsKey, "progress", exerciseId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/exercises/{exercise_id}/progress", {
          params: { path: { exercise_id: exerciseId! } },
        }),
      ),
    enabled: Boolean(exerciseId),
  });
}
