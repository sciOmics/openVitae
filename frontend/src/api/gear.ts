import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type GearInput, type GearUpdate } from "./client";

const gearKey = ["gear"] as const;

export function useGear() {
  return useQuery({
    queryKey: gearKey,
    queryFn: () => unwrap(api.GET("/api/v1/gear")),
  });
}

function useRefreshGear() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: gearKey });
}

export function useCreateGear() {
  const onSuccess = useRefreshGear();
  return useMutation({
    mutationFn: (body: GearInput) => unwrap(api.POST("/api/v1/gear", { body })),
    onSuccess,
  });
}

export function useUpdateGear() {
  const onSuccess = useRefreshGear();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: GearUpdate }) =>
      unwrap(api.PATCH("/api/v1/gear/{gear_id}", { params: { path: { gear_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteGear() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/gear/{gear_id}", { params: { path: { gear_id: id } } })),
    // Activities that used the gear now have none.
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

export function useMergeGear() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, into }: { id: string; into: string }) =>
      unwrap(
        api.POST("/api/v1/gear/{gear_id}/merge", {
          params: { path: { gear_id: id } },
          body: { into },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
