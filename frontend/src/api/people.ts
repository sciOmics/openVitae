import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./client";

/** People on this server, for the owner. Every key starts with this. */
const peopleKey = ["people"] as const;

export function usePeople() {
  return useQuery({ queryKey: peopleKey, queryFn: () => unwrap(api.GET("/api/v1/people")) });
}

/** Invites and password resets not yet used. */
export function useAccountLinks() {
  return useQuery({
    queryKey: [...peopleKey, "links"],
    queryFn: () => unwrap(api.GET("/api/v1/people/links")),
  });
}

export function useInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string | null; days: number }) =>
      unwrap(api.POST("/api/v1/people/invites", { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: peopleKey }),
  });
}

export function useResetLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, clearTwoFactor }: { id: string; clearTwoFactor: boolean }) =>
      unwrap(
        api.POST("/api/v1/people/{person_id}/reset", {
          params: { path: { person_id: id } },
          body: { clear_two_factor: clearTwoFactor, days: 2 },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: peopleKey }),
  });
}

export function useUpdatePerson() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; disabled?: boolean; local_network?: boolean }) =>
      unwrap(api.PATCH("/api/v1/people/{person_id}", { params: { path: { person_id: id } }, body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: peopleKey }),
  });
}

export function useDeletePerson() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      unwrap(
        api.DELETE("/api/v1/people/{person_id}", {
          params: { path: { person_id: id } },
          body: { password },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: peopleKey }),
  });
}

export function useCancelLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/people/links/{link_id}", { params: { path: { link_id: id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: peopleKey }),
  });
}
