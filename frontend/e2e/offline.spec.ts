import { expect, test } from "./support/fixtures";
import { expectToast, openTab } from "./support/ui";
import type { Page } from "@playwright/test";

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
  await page.getByRole("button", { name: "Mark set 1 done" }).click();
}

async function savedDuration(page: Page): Promise<number> {
  const [workout] = await (await page.request.get("/api/v1/activities")).json();
  return workout.duration_s;
}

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
