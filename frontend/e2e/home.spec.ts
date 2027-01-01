import { addMeasurements, createActivity, createGear } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { expectNoModal, expectToast, fillDuration } from "./support/ui";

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

test("the quick-log row: a weigh-in, food, a journal note and a run, each without leaving Home", async ({
  page,
}) => {
  await addMeasurements(page.request, [{ metric: "body_weight", value: 72.6, date: localDate(-1) }]);
  await createActivity(page.request, { type: "run", date: localDate(-3), distance_m: 5000, extra: {} });
  await page.goto("/");
  const row = page.getByRole("group", { name: "Log quickly" });

  await row.getByRole("button", { name: "Weigh-in" }).click();
  const weighIn = page.getByRole("dialog", { name: "Weigh-in" });
  await expect(weighIn.getByText("Last: 72.6 kg, yesterday")).toBeVisible();
  await weighIn.getByLabel("Weight (kg)").fill("72.3");
  await weighIn.getByRole("button", { name: "Save weigh-in" }).click();
  await expectToast(page, "Weigh-in saved");
  await expectNoModal(page);
  await expect(page.locator(".mantine-Card-root", { hasText: "Body and recovery" }).getByText("72.3 kg")).toBeVisible();

  await row.getByRole("button", { name: "Food" }).click();
  const food = page.getByRole("dialog", { name: "Add food" });
  await food.getByText("Quick", { exact: true }).click();
  await food.getByLabel("Name").fill("Banana");
  await food.getByLabel("Calories").fill("105");
  await food.getByRole("button", { name: "Add", exact: true }).click();
  await expectNoModal(page);

  await row.getByRole("button", { name: "Journal" }).click();
  const journal = page.getByRole("dialog", { name: "Journal" });
  await journal.getByLabel("Entry").fill("Slept well, legs fresh.");
  await journal.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);

  await row.getByRole("button", { name: "Activity" }).click();
  const activity = page.getByRole("dialog", { name: "Activity" });
  await expect(activity.getByRole("combobox", { name: "Type" })).toHaveValue("Run");
  await fillDuration(activity, "Duration", "30:00");
  await activity.getByLabel("Distance (km)").fill("5.2");
  await activity.getByRole("button", { name: "5", exact: true }).click();
  await activity.getByRole("button", { name: "Log activity" }).click();
  await expectToast(page, "Run logged");
  await expectNoModal(page);
  await expect(page.locator(".mantine-Card-root", { hasText: "Recent activities" })).toContainText("30:00 · 5.20 km");

  // All of it went where it belongs.
  await page.goto("/food");
  await expect(page.getByRole("region", { name: /./ }).filter({ hasText: "Banana" })).toBeVisible();
  await page.goto("/journal");
  await expect(page.getByText("Slept well, legs fresh.")).toBeVisible();
});
