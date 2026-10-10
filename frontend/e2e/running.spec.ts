import { createActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

test("running: race predictions, distance per week and aerobic efficiency", async ({ page }) => {
  const runs: [number, number, number, number][] = [
    // days ago, metres, seconds, average heart rate
    [20, 10_000, 3000, 152],
    [13, 16_000, 5600, 141],
    [6, 5000, 1380, 166],
    [2, 8000, 2700, 146],
  ];
  for (const [days, metres, seconds, hr] of runs) {
    await createActivity(page.request, {
      type: "run",
      date: localDate(-days),
      distance_m: metres,
      duration_s: seconds,
      avg_hr: hr,
      extra: {},
    });
  }
  await page.goto("/");
  await openMore(page, "Running");
  await expect(page.getByRole("heading", { name: "Running" })).toBeVisible();
  const predictions = page.locator(".mantine-Card-root", { hasText: "Race predictions" });
  // The 5 km run predicts itself; the 10 km comes from it by Riegel's formula.
  await expect(predictions.getByRole("row", { name: /^5 km/ })).toContainText("23:00");
  await expect(predictions.getByRole("row", { name: /^10 km/ })).toContainText("47:57");
  await expect(page.getByRole("img", { name: /Running distance per week/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Aerobic efficiency/ })).toBeVisible();
});
