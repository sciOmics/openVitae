import { OWNER } from "./support/api";
import { expect, test } from "./support/fixtures";
import { expectToast, openSettings, signOut } from "./support/ui";

// Nothing leaves the machine: the topic is a closed port on this computer.
const TOPIC = "http://127.0.0.1:9/training-topic";

test("notifications: saving a topic, keeping the token secret, and a test that fails", async ({
  page,
}) => {
  await page.goto("/");
  await openSettings(page, "Notifications");
  const card = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await card.getByLabel("ntfy topic").fill(TOPIC);
  await card.getByLabel("Access token").fill("tk_made_up");
  await card.getByRole("button", { name: "Save notifications" }).click();
  await expectToast(page, "Notifications saved");
  await expect(card.getByText("Saved (encrypted). Type a new one to replace it.")).toBeVisible();
  await expect(card.getByLabel("Access token")).toHaveValue("");

  await card.getByRole("button", { name: "Send a test" }).click();
  await expect(card.getByText(/^Not sent:/)).toBeVisible();

  await card.getByRole("button", { name: "Stop" }).click();
  await expect(card.getByRole("button", { name: "Send a test" })).toHaveCount(0);
});

test("notifications: a weigh-in reminder and load alerts, kept after a reload", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Notifications");
  const card = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await card.getByLabel("ntfy topic").fill(TOPIC);
  // From the keyboard: at phone size the fixed header and tab bar can cover a switch.
  await card.getByRole("switch", { name: "Weigh-in reminder" }).focus();
  await page.keyboard.press("Space");
  await card.getByLabel("After how many days").fill("10");
  await card.getByRole("switch", { name: "Training load jumps" }).focus();
  await page.keyboard.press("Space");
  await card.getByRole("button", { name: "Save notifications" }).click();
  await expectToast(page, "Notifications saved");

  await page.reload();
  const saved = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await expect(saved.getByRole("switch", { name: "Weigh-in reminder" })).toBeChecked();
  await expect(saved.getByLabel("After how many days")).toHaveValue("10");
  await expect(saved.getByRole("switch", { name: "Training load jumps" })).toBeChecked();
});

test("notifications: another service through Apprise, its address kept secret", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Notifications");
  const card = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await card.getByText("Another service", { exact: true }).click();
  // A webhook on a closed port of this computer: nothing leaves the machine.
  await card.getByLabel("Apprise address").fill("json://127.0.0.1:9/made-up-hook");
  await card.getByRole("button", { name: "Save notifications" }).click();
  await expectToast(page, "Notifications saved");
  await expect(card.getByText(/Saved \(encrypted\): sends to JSON/)).toBeVisible();
  await expect(card.getByLabel("Apprise address")).toHaveValue("");

  await card.getByRole("button", { name: "Send a test" }).click();
  await expect(card.getByText(/^Not sent:/)).toBeVisible();
  await expect(card.getByText(/made-up-hook/)).toHaveCount(0);
});

/**
 * Stands in for the browser's push service, which a test browser can't reach: subscribing gives
 * an address on a closed port of this computer (so nothing leaves the machine) and real keys.
 */
function standInPushService() {
  let subscription: PushSubscription | null = null;
  const base64url = (bytes: ArrayBuffer) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  PushManager.prototype.getSubscription = async () => subscription;
  PushManager.prototype.subscribe = async (options?: PushSubscriptionOptionsInit) => {
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const keys = {
      p256dh: base64url(await crypto.subtle.exportKey("raw", pair.publicKey)),
      auth: base64url(crypto.getRandomValues(new Uint8Array(16)).buffer),
    };
    const endpoint = `https://127.0.0.1:9/push/${crypto.randomUUID()}`;
    subscription = {
      endpoint,
      expirationTime: null,
      options: { userVisibleOnly: true, applicationServerKey: options?.applicationServerKey },
      toJSON: () => ({ endpoint, expirationTime: null, keys }),
      unsubscribe: async () => {
        subscription = null;
        return true;
      },
    } as unknown as PushSubscription;
    return subscription;
  };
}

test("notifications: from the app itself, on this device until signing out", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Safari has them only for an app added to the Home Screen");
  await page.context().grantPermissions(["notifications"]);
  await page.addInitScript(standInPushService);
  await page.goto("/");
  await openSettings(page, "Notifications");
  const card = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await card.getByText("This app", { exact: true }).click();
  await expect(card.getByText("No device has them turned on yet.")).toBeVisible();

  await card.getByRole("button", { name: "Turn on for this device" }).click();
  await expect(card.getByText("This device")).toBeVisible();
  await expect(card.getByText(/^Chrome on Android/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Turn on for this device" })).toHaveCount(0);
  // With nothing set up before, they're now set up to come this way.
  await card.getByRole("button", { name: "Send a test" }).click();
  await expect(card.getByText(/^Not sent: couldn't reach the push service/)).toBeVisible();

  await card.getByRole("button", { name: "Turn off" }).click();
  await expect(card.getByText("No device has them turned on yet.")).toBeVisible();
  await card.getByRole("button", { name: "Turn on for this device" }).click();
  await expect(card.getByText("This device")).toBeVisible();

  // Signing out turns them off here.
  await signOut(page);
  const signIn = await page.request.post("/api/v1/auth/login", {
    data: { username: OWNER.username, password: OWNER.password },
    headers: { "X-Requested-With": "openvitae-e2e" },
  });
  expect(signIn.ok()).toBe(true);
  expect(await (await page.request.get("/api/v1/push/devices")).json()).toEqual([]);
});

test("notifications: a message from the server shows on the device", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Delivered through Chromium's developer tools");
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const worker = page.context().serviceWorkers()[0] ?? (await page.context().waitForEvent("serviceworker"));
  // What the service worker shows, kept instead (a test browser has nowhere to show it).
  type Scope = { registration: ServiceWorkerRegistration; shown: string[] };
  await worker.evaluate(() => {
    const scope = globalThis as unknown as Scope;
    scope.shown = [];
    scope.registration.showNotification = async (title, options) => {
      scope.shown.push(`${title}: ${options?.body}`);
    };
  });
  const cdp = await page.context().newCDPSession(page);
  const registration = new Promise<string>((resolve) =>
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const live = registrations.find((r) => !r.isDeleted);
      if (live) resolve(live.registrationId);
    }),
  );
  await cdp.send("ServiceWorker.enable");
  // As the browser hands it over once it's decrypted.
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: new URL(page.url()).origin,
    registrationId: await registration,
    data: JSON.stringify({ title: "Time to weigh in", body: "A made-up reminder." }),
  });
  await expect
    .poll(() => worker.evaluate(() => (globalThis as unknown as Scope).shown))
    .toEqual(["Time to weigh in: A made-up reminder."]);
});
