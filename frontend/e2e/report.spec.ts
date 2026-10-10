import { addMeasurements, createActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

test("the weekly report sets this week against the four before", async ({ page }) => {
  // This week: a long run and a class. The four weeks before: an 8 km run each.
  await createActivity(page.request, {
    type: "run",
    date: localDate(0),
    distance_m: 12_000,
    duration_s: 4200,
    rpe: 6,
    extra: {},
  });
  await createActivity(page.request, {
    type: "bjj",
    date: localDate(0),
    duration_s: 5400,
    rpe: 7,
    extra: {},
  });
  for (const weeksAgo of [1, 2, 3, 4]) {
    await createActivity(page.request, {
      type: "run",
      date: localDate(-7 * weeksAgo),
      distance_m: 8000,
      duration_s: 2700,
      rpe: 5,
      extra: {},
    });
  }
  await addMeasurements(page.request, [
    { metric: "resting_hr", value: 49, date: localDate(-10) },
    { metric: "resting_hr", value: 55, date: localDate(0) },
  ]);

  await page.goto("/");
  await openMore(page, "Weekly report");
  await expect(page.getByText("This week", { exact: true })).toBeVisible();
  const training = page.locator(".mantine-Card-root", { hasText: "Training" });
  await expect(training.getByText("12.0 km", { exact: true }).first()).toBeVisible();
  await expect(training.getByText("+50% on your usual 8.0 km")).toBeVisible();
  await expect(training.getByText("Martial arts")).toBeVisible();
  const recovery = page.locator(".mantine-Card-root", { hasText: "Body and recovery" });
  // Resting heart rate up is the wrong way.
  await expect(recovery.getByText("+12% on your usual 49 bpm")).toBeVisible();

  await page.getByRole("button", { name: "Week before" }).click();
  await expect(page.getByText("Last week", { exact: true })).toBeVisible();
  await expect(training.getByText("8.0 km", { exact: true }).first()).toBeVisible();
});
