/**
 * The app's own notifications (Web Push), the browser's side: its subscription at its push
 * service (Apple's, Google's or Mozilla's), which the server sends to. The service worker shows
 * them (public/push.js).
 */

/** Whether this browser can get them. */
export function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** An iPhone or iPad, where they come only to the app added to the Home Screen. */
export function onAppleMobile(): boolean {
  const agent = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
}

/** Base64url (as the server gives its key) to bytes. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64url.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

function sameBytes(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const bytes = new Uint8Array(a);
  return bytes.every((value, i) => value === b[i]);
}

/** The service worker, which shows them; there's none while developing with `pnpm dev`. */
async function serviceWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
  ]);
  if (!registration) throw new Error("The app isn't fully loaded yet: reload the page and try again");
  return registration;
}

/** This browser's subscription, if it has one. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/**
 * Subscribe this browser with the server's key, once it's allowed to show notifications. The
 * permission is asked for by the caller, straight from a tap: Safari allows it only then.
 */
export async function subscribe(
  permission: Promise<NotificationPermission>,
  publicKey: string,
): Promise<PushSubscription> {
  if ((await permission) !== "granted") {
    throw new Error("Notifications are blocked for openVitae: allow them in the browser's or phone's settings, then try again");
  }
  const registration = await serviceWorker();
  const key = keyBytes(publicKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing && sameBytes(existing.options.applicationServerKey, key)) return existing;
  // Subscribed with another key (the server's was replaced): only one can be held.
  await existing?.unsubscribe();
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}
