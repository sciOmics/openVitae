import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authKey } from "./auth";
import { api, unwrap, type ProfileUpdate } from "./client";

const profileKey = ["profile"] as const;

/** Display preferences and body facts; most screens need it to format values. */
export function useProfile() {
  return useQuery({
    queryKey: profileKey,
    queryFn: () => unwrap(api.GET("/api/v1/profile")),
    staleTime: Infinity, // changes only through useUpdateProfile, which refreshes it
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ProfileUpdate) => unwrap(api.PATCH("/api/v1/profile", { body })),
    onSuccess: (profile) => {
      queryClient.setQueryData(profileKey, profile);
      // The display name is also part of the signed-in user.
      return queryClient.invalidateQueries({ queryKey: authKey });
    },
  });
}
