import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authKey } from "./auth";
import { api, unwrap, type PasswordAndCodeBody } from "./client";

const twoFactorKey = [...authKey, "2fa"] as const;

export function useTwoFactorStatus() {
  return useQuery({
    queryKey: twoFactorKey,
    queryFn: () => unwrap(api.GET("/api/v1/auth/2fa")),
  });
}

/** Step 1 of setup: confirm the password, get a secret and QR code for the authenticator app. */
export function useBeginTwoFactorSetup() {
  return useMutation({
    mutationFn: (password: string) =>
      unwrap(api.POST("/api/v1/auth/2fa/setup", { body: { password } })),
  });
}

/** Step 2 of setup: confirm a code from the app. Returns recovery codes, shown only once. */
export function useEnableTwoFactor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      unwrap(api.POST("/api/v1/auth/2fa/enable", { body: { code } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKey }),
  });
}

export function useDisableTwoFactor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PasswordAndCodeBody) =>
      unwrap(api.POST("/api/v1/auth/2fa/disable", { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKey }),
  });
}

export function useRegenerateRecoveryCodes() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PasswordAndCodeBody) =>
      unwrap(api.POST("/api/v1/auth/2fa/recovery-codes", { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: twoFactorKey }),
  });
}
