import { addMeasurements, createActivity } from "./support/api";
import { localDate, weekdayIndex } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

test("the weekly report sets this week against the four before", async ({ page }) => {
  // This week: a long run and a class. The four weeks before: an 8 km run each.
  await createActivity(page.request, {
    type: "run",
    date: localDate(0),
    distance_m: 9_600,
    duration_s: 3400,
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
  // On a Monday it opens on last week (see below).
  if (weekdayIndex(localDate(0)) === 0) await page.getByRole("button", { name: "Week after" }).click();
  await expect(page.getByText("This week", { exact: true })).toBeVisible();
  const training = page.locator(".mantine-Card-root", { hasText: "Training" });
  await expect(training.getByText("9.6 km", { exact: true }).first()).toBeVisible();
  await expect(training.getByText("+20% on your usual 8.0 km")).toBeVisible();
  await expect(training.getByText("Martial arts")).toBeVisible();
  const recovery = page.locator(".mantine-Card-root", { hasText: "Body and recovery" });
  // Resting heart rate up is the wrong way.
  await expect(recovery.getByText("+12% on your usual 49 bpm")).toBeVisible();

  await page.getByRole("button", { name: "Week before" }).click();
  await expect(page.getByText("Last week", { exact: true })).toBeVisible();
  await expect(training.getByText("8.0 km", { exact: true }).first()).toBeVisible();
});

test("on a Monday the report opens on the week just ended", async ({ page }) => {
  // The browser's clock on this week's Monday, morning; the run was the day before.
  const monday = localDate(-weekdayIndex(localDate(0)));
  const sunday = localDate(-weekdayIndex(localDate(0)) - 1);
  await createActivity(page.request, { type: "run", date: sunday, distance_m: 12_300, duration_s: 4000, extra: {} });
  await page.clock.install({ time: new Date(`${monday}T09:00:00+13:00`) });

  await page.goto("/report");
  await expect(page.getByText("Last week", { exact: true })).toBeVisible();
  const training = page.locator(".mantine-Card-root", { hasText: "Training" });
  await expect(training.getByText("12.3 km", { exact: true }).first()).toBeVisible();
  // This week is a tap away.
  await page.getByRole("button", { name: "Week after" }).click();
  await expect(page.getByText("This week", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Week after" })).toBeDisabled();
});
