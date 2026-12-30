import type { Route } from "@playwright/test";
import type { GarminStatus } from "../src/api/client";
import { expect, test } from "./support/fixtures";
import { openMore, openSettings } from "./support/ui";

// Nothing here reaches Garmin: the form is checked in the browser before anything is sent.
test("the Garmin Connect card explains linking and checks the form first", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Garmin Connect");
  const card = page.locator(".mantine-Card-root", { hasText: "Link Garmin Connect" });
  await expect(card.getByText(/no official access for individuals/)).toBeVisible();
  await expect(card.getByText(/isn't stored/)).toBeVisible();
  await card.getByRole("button", { name: "Link Garmin Connect" }).click();
  await expect(card.getByText("Your Garmin Connect email")).toBeVisible();
  await expect(card.getByText("Your Garmin Connect password")).toBeVisible();
});

// No Garmin account in tests, so the server's answer stands in for one that synced. Without the
// service worker: WebKit's requests through it pass the route by.
test.describe(() => {
  test.use({ serviceWorkers: "block" });
  test("Garmin's training status and race predictions show beside openVitae's own", async ({ page }) => {
    await page.route("**/api/v1/insights/garmin", (route) =>
      route.fulfill({
        json: {
          training_status: "productive",
          training_status_on: "2026-12-28",
          predictions: [
            { distance_m: 5000, name: "5 km", seconds: 1395 },
            { distance_m: 42195, name: "Marathon", seconds: 13500 },
          ],
          predictions_on: "2026-12-28",
        },
      }),
    );
    await page.goto("/");
    await openMore(page, "Running");
    const garmin = page.getByRole("group", { name: "Garmin's predictions" });
    await expect(garmin.getByRole("row", { name: "Garmin 5 km" })).toContainText("23:15");
    await expect(garmin.getByRole("row", { name: "Garmin Marathon" })).toContainText("3:45:00");

    await openMore(page, "Load and recovery");
    await expect(page.getByText("Garmin's training status:")).toContainText("Productive: fitness is rising");
  });

  test("what Garmin brings in can be chosen, and what's in already removed", async ({ page }) => {
    let status: GarminStatus = {
      state: "connected",
      account_name: "Test Runner",
      sync_activities: true,
      sync_wellness: true,
      left_out: [],
      fetched: { stress: 12, steps: 30, training_status: 1 },
      syncing: false,
      last_sync_at: new Date().toISOString(),
      last_attempt_at: null,
      last_error: null,
      paused_until: null,
      activities_until: null,
      wellness_until: null,
      history_from: null,
      activities_history_to: null,
      wellness_history_to: null,
      activities_fetched: 4,
    };
    const removed: string[] = [];
    const answer = (route: Route) => route.fulfill({ json: status });
    await page.route("**/api/v1/connections/garmin", async (route) => {
      if (route.request().method() === "PATCH") {
        status = { ...status, ...(route.request().postDataJSON() as Partial<GarminStatus>) };
      }
      await answer(route);
    });
    await page.route("**/api/v1/connections/garmin/fetched/*", async (route) => {
      const item = route.request().url().split("/").at(-1)!;
      removed.push(item);
      const fetched = { ...status.fetched };
      delete fetched[item];
      status = { ...status, fetched };
      await answer(route);
    });

    await page.goto("/");
    await openSettings(page, "Garmin Connect");
    const choices = page.getByRole("group", { name: "What to bring in" });
    await expect(choices.getByRole("checkbox", { name: "Stress" })).toBeChecked();
    await choices.getByRole("checkbox", { name: "Stress" }).click();
    await choices.getByRole("checkbox", { name: "Training status" }).click();
    await expect(choices.getByRole("checkbox", { name: "Stress" })).not.toBeChecked();
    await expect.poll(() => status.left_out).toEqual(["stress", "training_status"]);

    // What came in before stays until it's removed.
    await expect(choices).toContainText("Left out, but already brought in: Stress (12 days), Training status.");
    await choices.getByRole("button", { name: "Remove what's already in" }).click();
    await choices.getByRole("button", { name: "Remove them" }).click();
    await expect(choices.getByText(/already brought in/)).toHaveCount(0);
    expect(removed).toEqual(["stress", "training_status"]);
  });
});
