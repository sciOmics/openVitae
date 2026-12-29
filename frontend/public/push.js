// The app's own notifications (Web Push), loaded into the service worker that vite-plugin-pwa
// makes: show each message the server sends, and open the app when one is tapped. The server
// encrypts each message for this browser alone, and the browser decrypts it before it's here.

self.addEventListener("push", (event) => {
  let message = { title: "openVitae", body: "" };
  try {
    message = { ...message, ...event.data.json() };
  } catch {
    message.body = event.data ? event.data.text() : "";
  }
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: "/pwa-192x192.png",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const app = open.find((client) => "focus" in client);
      return app ? app.focus() : self.clients.openWindow("/");
    }),
  );
});

function keyBytes(base64url) {
  const text = atob(base64url.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

// Some browsers renew a subscription now and then: tell the server the new one (the old one is
// forgotten the first time its push service refuses a message for it).
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      let subscription = event.newSubscription;
      if (!subscription) {
        const answer = await fetch("/api/v1/push/key");
        if (!answer.ok) return;
        const { public_key } = await answer.json();
        subscription = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(public_key),
        });
      }
      await fetch("/api/v1/push/devices", {
        method: "POST",
        // The server refuses changes without this header (it guards against forged requests).
        headers: { "Content-Type": "application/json", "X-Requested-With": "openvitae" },
        body: JSON.stringify(subscription),
      });
    })(),
  );
});
