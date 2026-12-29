import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  unwrap,
  type LoginBody,
  type LoginResult,
  type PasswordChangeBody,
  type SetupBody,
} from "./client";
import { forgetKeptCopy, STARTED_AT } from "../lib/offlineCache";
import { stopHere } from "./push";

/** Every auth-related query key starts with this, so one invalidation refreshes them all. */
export const authKey = ["auth"] as const;
const statusKey = [...authKey, "status"] as const;

// While the app shows what's kept on this device, how often to check for the server again.
const RETRY_SERVER_MS = 30_000;

/** Whether first-run setup is needed, and who (if anyone) is signed in. */
export function useAuthStatus() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: statusKey,
    queryFn: async ({ queryKey }) => {
      const status = await unwrap(api.GET("/api/v1/auth/status"));
      // The server is back after the app showed the kept copy: fetch everything afresh.
      const before = queryClient.getQueryState(queryKey);
      if (before?.data && before.dataUpdatedAt < STARTED_AT) {
        void queryClient.invalidateQueries({ predicate: (query) => query.queryKey !== queryKey });
      }
      return status;
    },
    refetchInterval: (query) =>
      query.state.data && query.state.dataUpdatedAt < STARTED_AT ? RETRY_SERVER_MS : false,
  });
}

export function useSetup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SetupBody) => unwrap(api.POST("/api/v1/auth/setup", { body })),
    onSuccess: () => {
      forgetKeptCopy();
      return queryClient.invalidateQueries({ queryKey: statusKey });
    },
  });
}

/** Password step of sign-in. The result says whether a second-factor code is still needed. */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginBody) => unwrap(api.POST("/api/v1/auth/login", { body })),
    onSuccess: (result: LoginResult) => {
      if (!result.user) return;
      forgetKeptCopy();
      return queryClient.invalidateQueries({ queryKey: statusKey });
    },
  });
}

/** Code step of sign-in: an authenticator code or a recovery code. */
export function useLoginSecondFactor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      unwrap(api.POST("/api/v1/auth/login/2fa", { body: { code } })),
    onSuccess: () => {
      forgetKeptCopy();
      return queryClient.invalidateQueries({ queryKey: statusKey });
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      // The app's own notifications stop on this device; signing out doesn't wait long for it.
      await Promise.race([stopHere().catch(() => {}), new Promise((done) => setTimeout(done, 5000))]);
      return unwrap(api.POST("/api/v1/auth/logout"));
    },
    // Clear every cached response from the signed-in session, here and kept on the device, and
    // refetch what's on screen, including the auth status, which switches the app to the
    // sign-in screen.
    onSuccess: () => {
      forgetKeptCopy();
      return queryClient.resetQueries();
    },
  });
}

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PasswordChangeBody) =>
      unwrap(api.POST("/api/v1/auth/password", { body })),
    // The access tokens may have gone with the old password.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tokens"] }),
  });
}
