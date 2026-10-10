import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  unwrap,
  type LoginBody,
  type LoginResult,
  type PasswordChangeBody,
  type SetupBody,
} from "./client";

/** Every auth-related query key starts with this, so one invalidation refreshes them all. */
export const authKey = ["auth"] as const;
const statusKey = [...authKey, "status"] as const;

/** Whether first-run setup is needed, and who (if anyone) is signed in. */
export function useAuthStatus() {
  return useQuery({
    queryKey: statusKey,
    queryFn: () => unwrap(api.GET("/api/v1/auth/status")),
  });
}

export function useSetup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SetupBody) => unwrap(api.POST("/api/v1/auth/setup", { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: statusKey }),
  });
}

/** Password step of sign-in. The result says whether a second-factor code is still needed. */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginBody) => unwrap(api.POST("/api/v1/auth/login", { body })),
    onSuccess: (result: LoginResult) => {
      if (result.user) return queryClient.invalidateQueries({ queryKey: statusKey });
    },
  });
}

/** Code step of sign-in: an authenticator code or a recovery code. */
export function useLoginSecondFactor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      unwrap(api.POST("/api/v1/auth/login/2fa", { body: { code } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: statusKey }),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auth/logout")),
    // Clear every cached response from the signed-in session and refetch what's on screen,
    // including the auth status, which switches the app to the sign-in screen.
    onSuccess: () => queryClient.resetQueries(),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: PasswordChangeBody) =>
      unwrap(api.POST("/api/v1/auth/password", { body })),
  });
}
