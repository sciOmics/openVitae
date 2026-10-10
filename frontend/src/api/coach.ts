import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type CoachMessage, type CoachSettingsInput } from "./client";

const settingsKey = ["coach", "settings"] as const;
const messagesKey = ["coach", "messages"] as const;

export function useCoachSettings() {
  return useQuery({
    queryKey: settingsKey,
    queryFn: () => unwrap(api.GET("/api/v1/coach/settings")),
  });
}

export function useSaveCoachSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CoachSettingsInput) => unwrap(api.PUT("/api/v1/coach/settings", { body })),
    onSuccess: (saved) => queryClient.setQueryData(settingsKey, saved),
  });
}

export function useRemoveCoachSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/coach/settings")),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKey }),
  });
}

/** Asks the model to say it's ready; nothing from the log is sent. */
export function useTestCoach() {
  return useMutation({ mutationFn: () => unwrap(api.POST("/api/v1/coach/test")) });
}

export function useCoachMessages() {
  return useQuery({
    queryKey: messagesKey,
    queryFn: () => unwrap(api.GET("/api/v1/coach/messages")),
  });
}

export function useAskCoach() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => unwrap(api.POST("/api/v1/coach/messages", { body: { text } })),
    // The question and answer join the conversation together, once answered.
    onSuccess: ({ question, answer }) =>
      queryClient.setQueryData<CoachMessage[]>(messagesKey, (old) => [...(old ?? []), question, answer]),
  });
}

export function useClearCoach() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/coach/messages")),
    onSuccess: () => queryClient.setQueryData<CoachMessage[]>(messagesKey, []),
  });
}

/** The coach's model reads a note into a workout, activities and measurements to confirm:
 * nothing is saved. */
export function useReadNote() {
  return useMutation({
    mutationFn: (body: { text: string; date: string }) =>
      unwrap(api.POST("/api/v1/coach/read-note", { body })),
  });
}

/** The coach drafts planned workouts to choose from: nothing is planned. */
export function useDraftPlan() {
  return useMutation({
    mutationFn: (body: { request: string; start: string; weeks: number }) =>
      unwrap(api.POST("/api/v1/coach/draft-plan", { body })),
  });
}
