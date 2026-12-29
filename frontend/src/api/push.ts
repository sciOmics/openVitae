import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { currentSubscription, pushSupported, subscribe } from "../lib/push";
import { api, unwrap, type PushDevice } from "./client";
import type { components } from "./schema";

const pushKey = ["push"] as const;
const devicesKey = [...pushKey, "devices"] as const;
const hereKey = [...pushKey, "here"] as const;

/** The phones and computers where the app's own notifications are on. */
export function usePushDevices() {
  return useQuery({
    queryKey: devicesKey,
    queryFn: () => unwrap(api.GET("/api/v1/push/devices")),
  });
}

/** This browser's address at its push service (null without a subscription), to find it among
 * the devices. */
export function useThisDevice() {
  return useQuery({
    queryKey: hereKey,
    queryFn: async () => (await currentSubscription())?.endpoint ?? null,
    enabled: pushSupported(),
  });
}

/** Turn them on for this device: pass Notification.requestPermission(), called straight from
 * the tap. With no notifications set up yet, they're set up to come this way. */
export function useTurnOnHere() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (permission: Promise<NotificationPermission>) => {
      const { public_key } = await unwrap(api.GET("/api/v1/push/key"));
      const subscription = await subscribe(permission, public_key);
      const body = subscription.toJSON() as components["schemas"]["DeviceIn"];
      return unwrap(api.POST("/api/v1/push/devices", { body }));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      return queryClient.invalidateQueries({ queryKey: pushKey });
    },
  });
}

async function remove(device: PushDevice): Promise<void> {
  await unwrap(
    api.DELETE("/api/v1/push/devices/{device_id}", { params: { path: { device_id: device.id } } }),
  );
}

/** Stop them on a device; on this one, the browser's subscription ends too. */
export function useRemovePushDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (device: PushDevice) => {
      await remove(device);
      const subscription = await currentSubscription();
      if (subscription?.endpoint === device.endpoint) await subscription.unsubscribe();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pushKey }),
  });
}

/**
 * Before signing out: stop them on this device, so they don't keep coming to it. The browser's
 * subscription ends even if the server can't be reached (it forgets the device the first time
 * the push service refuses a message for it).
 */
export async function stopHere(): Promise<void> {
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return;
  try {
    const devices = await unwrap(api.GET("/api/v1/push/devices"));
    const here = devices.find((d) => d.endpoint === subscription.endpoint);
    if (here) await remove(here);
  } finally {
    await subscription.unsubscribe().catch(() => false);
  }
}
