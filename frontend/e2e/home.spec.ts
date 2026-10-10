import { addMeasurements, createActivity, createGear } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";

test("Home shows the latest body numbers and shoes near the end of their life", async ({ page }) => {
  await addMeasurements(page.request, [
    { metric: "body_weight", value: 74.0, date: localDate(-90) },
    { metric: "body_weight", value: 73.0, date: localDate(-45) },
    { metric: "body_weight", value: 72.0, date: localDate(-1) },
    { metric: "resting_hr", value: 58, date: localDate(0) },
  ]);
  const shoes = await createGear(page.request, {
    kind: "shoes",
    name: "Daily Trainer 3",
    initial_distance_m: 700_000,
    retire_at_m: 800_000,
    default_for: [],
    aliases: [],
  });
  await createActivity(page.request, {
    type: "run",
    date: localDate(-2),
    distance_m: 30_000,
    gear_id: shoes.id,
    extra: {},
  });

  await page.goto("/");
  const body = page.locator(".mantine-Card-root", { hasText: "Body and recovery" });
  await expect(body.getByText("72.0 kg")).toBeVisible();
  // The smoothed trend fell over the month, which is shown without judging it (weight has no
  // better direction).
  await expect(body.getByText("−1.0 kg in 30 days")).toBeVisible();
  await expect(body.getByText("58 bpm")).toBeVisible();
  await expect(body.getByText("Today")).toBeVisible();

  const alert = page.getByRole("alert").filter({ hasText: "Shoes near the end of their life" });
  await expect(alert).toContainText("Daily Trainer 3: 730 km of 800 km.");
  await alert.getByRole("link", { name: "See gear" }).click();
  await expect(page.getByRole("heading", { name: "Gear" })).toBeVisible();
});
