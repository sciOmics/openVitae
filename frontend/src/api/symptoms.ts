import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type SymptomInput, type SymptomUpdate } from "./client";

const symptomsKey = ["symptoms"] as const;

/** All symptoms, or those tied to one activity. */
export function useSymptoms(activityId?: string) {
  return useQuery({
    queryKey: [...symptomsKey, activityId ?? "all"],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/symptoms", {
          params: { query: activityId ? { activity_id: activityId } : {} },
        }),
      ),
  });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: symptomsKey });
}

export function useCreateSymptom() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (body: SymptomInput) => unwrap(api.POST("/api/v1/symptoms", { body })),
    onSuccess,
  });
}

export function useUpdateSymptom() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: SymptomUpdate }) =>
      unwrap(
        api.PATCH("/api/v1/symptoms/{symptom_id}", { params: { path: { symptom_id: id } }, body }),
      ),
    onSuccess,
  });
}

export function useDeleteSymptom() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/symptoms/{symptom_id}", { params: { path: { symptom_id: id } } })),
    onSuccess,
  });
}
