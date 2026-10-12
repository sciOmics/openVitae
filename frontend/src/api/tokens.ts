import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type AccessTokenInput } from "./client";

const tokensKey = ["tokens"] as const;

export function useAccessTokens() {
  return useQuery({
    queryKey: tokensKey,
    queryFn: () => unwrap(api.GET("/api/v1/tokens")),
  });
}

/** The kinds of data an assistant token can be given to look at. */
export function useDataKinds() {
  return useQuery({
    queryKey: [...tokensKey, "kinds"],
    queryFn: () => unwrap(api.GET("/api/v1/tokens/kinds")),
    staleTime: Infinity,
  });
}

export function useCreateAccessToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AccessTokenInput) => unwrap(api.POST("/api/v1/tokens", { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tokensKey }),
  });
}

export function useRevokeAccessToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/tokens/{token_id}", { params: { path: { token_id: id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tokensKey }),
  });
}
