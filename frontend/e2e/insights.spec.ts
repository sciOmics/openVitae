import { addMeasurements, createActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

test("load and recovery: weekly load, the load ratio, and HRV against its normal range", async ({
  page,
}) => {
  // Six weeks of training, every other day, so the ratio has history to compare with.
  for (let day = 42; day >= 0; day -= 2) {
    await createActivity(page.request, {
      type: day % 4 === 0 ? "run" : "bjj",
      date: localDate(-day),
      duration_s: 3000,
      rpe: 6,
      extra: {},
    });
  }
  // One without an effort, which can't count.
  await createActivity(page.request, {
    type: "yoga",
    date: localDate(-1),
    duration_s: 1800,
    extra: {},
  });
  const readings = Array.from({ length: 30 }, (_, n) => ({
    metric: "hrv",
    value: 46 + (n % 3) * 3,
    date: localDate(n - 29),
  }));
  await addMeasurements(page.request, readings);

  await page.goto("/");
  await openMore(page, "Load and recovery");
  await expect(page.getByRole("heading", { name: "Load and recovery" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Training load per week" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Load ratio over time/ })).toBeVisible();
  await expect(page.getByText("In your usual range.")).toBeVisible();
  await expect(page.getByText(/1 session in this period had no effort/)).toBeVisible();

  const hrv = page.locator(".mantine-Card-root", { hasText: "Heart rate variability" });
  await expect(hrv.getByText(/within your normal range/)).toBeVisible();
  const resting = page.locator(".mantine-Card-root", { hasText: "Resting heart rate" });
  await expect(resting.getByText(/No readings in this period/)).toBeVisible();
});
