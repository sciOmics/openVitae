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
});
