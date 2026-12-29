import type { Page } from "@playwright/test";
import { createSupplement, listMeasurements } from "./support/api";
import { expect, test } from "./support/fixtures";
import { expectToast, openTab } from "./support/ui";

/** The app itself is kept offline by its service worker: wait until it's installed, and serves
 * the page from the next load on. */
async function waitForServiceWorker(page: Page) {
  const active = () =>
    page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active));
  await expect.poll(active).toBe(true);
  if (await page.evaluate(() => navigator.serviceWorker.controller === null)) await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Wait until what the app shows is kept on the device too (it's written a moment later). */
async function waitForKeptCopy(page: Page, ...roots: string[]) {
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("openvitae.cache") ?? ""))
    .toMatch(new RegExp(roots.map((root) => `(?=.*\\["${root}")`).join("")));
}

/** Says what the cloud in the header says when tapped: that there's no connection, and what's
 * waiting to be sent. */
async function expectSyncDetails(page: Page, text: RegExp) {
  await page
    .getByRole("banner")
    .getByRole("button", { name: /^(Offline|Can't reach the server|\d+ changes? waiting)/ })
    .click();
  await expect(page.getByRole("dialog").getByText(text)).toBeVisible();
  await page.keyboard.press("Escape");
}

/** An empty workout with one timed set, done, started at a faked ``start``. */
async function startWorkout(page: Page, start: string) {
  // The browser's clock is faked, so the hours in between don't have to pass.
  await page.clock.install({ time: new Date(start) });
  await page.goto("/");
  await openTab(page, "Workouts");
  await page.getByRole("button", { name: "Empty workout" }).click();
  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByPlaceholder("Search exercises").fill("Plank");
  await picker.getByRole("button", { name: /^Plank/ }).click();
  await page.getByLabel("Time").fill("0:40");
  await page.getByRole("button", { name: "Mark set 1 of Plank done" }).click();
}

async function savedDuration(page: Page): Promise<number> {
  const [workout] = await (await page.request.get("/api/v1/activities")).json();
  return workout.duration_s;
}

test.describe("with the server out of reach", () => {
  // Stands in for the server with page.route, which can't see requests that pass through the
  // service worker in WebKit (it controls the page from its first load).
  test.use({ serviceWorkers: "block" });

  test("a workout that couldn't be saved keeps its end when Finish is tapped again", async ({
    page,
  }) => {
    await startWorkout(page, "2026-10-09T06:30:00Z");
    // Fifty minutes later, with the server out of reach.
    await page.clock.fastForward("50:00");
    await page.route("**/api/v1/workouts", (route) => route.abort("internetdisconnected"));
    await page.getByRole("button", { name: "Finish workout" }).click();
    await expect(page.getByText(/^Couldn't reach the server/)).toBeVisible();
    await expect(page.getByText(/^Started .* · 50:0\d$/)).toBeVisible(); // the clock stopped

    // Two hours after that, it can be reached again.
    await page.clock.fastForward("02:00:00");
    await page.unroute("**/api/v1/workouts");
    await page.getByRole("button", { name: "Finish workout" }).click();
    await expectToast(page, "Workout saved");
    expect(await savedDuration(page)).toBeGreaterThanOrEqual(50 * 60);
    expect(await savedDuration(page)).toBeLessThan(55 * 60);
  });
});

test("offline, a finished workout is saved by itself once the phone is back online", async ({
  page,
  context,
}) => {
  await startWorkout(page, "2026-10-09T06:30:00Z");
  await page.clock.fastForward("45:00");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Finish workout" }).click();
  await expect(page.getByText(/^No connection: this is saved as soon as there is one/)).toBeVisible();

  await page.clock.fastForward("01:00:00");
  await context.setOffline(false);
  await expectToast(page, "Workout saved");
  expect(await savedDuration(page)).toBeLessThan(50 * 60);
});

test("without a connection, the app opens from what's kept on the phone, workout included", async ({
  page,
  context,
  browserName,
}) => {
  // Playwright's setOffline in WebKit cuts off the service worker too, which a phone doesn't.
  test.skip(browserName === "webkit", "WebKit's setOffline stops the service worker");
  await page.goto("/");
  await waitForServiceWorker(page);
  await openTab(page, "Workouts");
  await page.getByRole("button", { name: "Empty workout" }).click();
  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByPlaceholder("Search exercises").fill("Plank");
  await picker.getByRole("button", { name: /^Plank/ }).click();
  await page.getByLabel("Time").fill("0:40");
  await page.getByRole("button", { name: "Mark set 1 of Plank done" }).click();
  await waitForKeptCopy(page, "auth", "profile", "templates", "exercises");

  // The phone closed the app in the background; it's opened again in a gym with no signal.
  await context.setOffline(true);
  await page.reload();
  await expectSyncDetails(page, /^Offline: you're seeing what's kept on/);
  await expect(page.getByRole("button", { name: "Set 1 of Plank done; tap to undo" })).toBeVisible();
  // More exercises come from the library kept on the phone.
  await page.getByRole("button", { name: "Add exercise" }).click();
  await picker.getByPlaceholder("Search exercises").fill("Push-up");
  await expect(picker.getByRole("button", { name: /^Push-up/ })).toBeVisible();
});

test("ticks and weigh-ins without a connection are kept, and sent once back online", async ({
  page,
  context,
  browserName,
}) => {
  // Playwright's setOffline in WebKit cuts off the service worker too, which a phone doesn't.
  test.skip(browserName === "webkit", "WebKit's setOffline stops the service worker");
  await createSupplement(page.request, { name: "Magnesium", dose: 200, unit: "mg" });
  await page.goto("/");
  await waitForServiceWorker(page);
  await expect(page.getByRole("button", { name: "Magnesium: tap to log" })).toBeVisible();
  await waitForKeptCopy(page, "auth", "supplements");

  await context.setOffline(true);
  await page.getByRole("button", { name: "Magnesium: tap to log" }).click();
  await expect(page.getByRole("button", { name: "Magnesium: taken today, tap to undo" })).toBeVisible();
  await expectSyncDetails(page, /^1 change waiting to be sent: Magnesium: 200 mg/);
  await openTab(page, "Body");
  await page.getByLabel(/^Weight/).fill("81.3");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expectToast(page, "Weigh-in saved on this phone: it's sent once you're back online");

  // Closed and opened again, still offline: nothing is lost.
  await page.reload();
  await expectSyncDetails(page, /^2 changes waiting to be sent/);
  await openTab(page, "Home");
  await expect(page.getByRole("button", { name: "Magnesium: taken today, tap to undo" })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByRole("status", { name: "All changes sent" })).toBeVisible();
  await expect(page.getByRole("button", { name: /waiting/ })).toHaveCount(0);
  const intakes = await (await page.request.get("/api/v1/supplements/intakes")).json();
  expect(intakes).toHaveLength(1);
  const weights = await listMeasurements(page.request, "body_weight");
  expect(weights.map((reading) => reading.value)).toEqual([81.3]);
});

test("a change the server refuses once back online is shown, to discard", async ({ page, context, browserName }) => {
  // Playwright's setOffline in WebKit cuts off the service worker too, which a phone doesn't.
  test.skip(browserName === "webkit", "WebKit's setOffline stops the service worker");
  await page.goto("/");
  await waitForServiceWorker(page);
  await openTab(page, "Body");
  await context.setOffline(true);
  await page.getByLabel(/^Weight/).fill("69.4");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expectToast(page, "Weigh-in saved on this phone: it's sent once you're back online");

  await page.route("**/api/v1/measurements", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 422, json: { detail: "Not a plausible body weight" } })
      : route.fallback(),
  );
  await context.setOffline(false);
  const refused = page.getByRole("alert").filter({ hasText: "Not saved: the server refused these" });
  await expect(refused).toContainText("Weigh-in: 69.4 kg: Not a plausible body weight");
  await refused.getByRole("button", { name: "Discard" }).click();
  await expect(refused).toHaveCount(0);
});

test.describe(() => {
  // With a service worker, WebKit's requests skip page.route; the kept copy is the app's own,
  // in localStorage, so the page can come from the server.
  test.use({ serviceWorkers: "block" });
  test("with a connection but no answer from the server, the kept copy is shown too", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
  await waitForKeptCopy(page, "auth", "profile");

  // Wi-Fi without a way to the server: requests to it fail.
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await page.reload();
  await expectSyncDetails(page, /^Can't reach the openVitae server: you're seeing what's kept/);
  await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
  });
});

test("signing out with changes still waiting asks first", async ({ page, context }) => {
  await createSupplement(page.request, { name: "Magnesium", dose: 200, unit: "mg" });
  await page.goto("/");
  await waitForServiceWorker(page);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Magnesium: tap to log" }).click();
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const confirm = page.getByRole("dialog", { name: "Sign out?" });
  await expect(confirm).toContainText("1 change made without a connection hasn't been sent yet");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expectSyncDetails(page, /^1 change waiting to be sent/);
});
