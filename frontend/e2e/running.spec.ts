import { createActivity, updateProfile, uploadRecording } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { gpxRun, twoDaysAgo } from "./support/recordings";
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

test("running: time in heart-rate zones per week", async ({ page }) => {
  await page.goto("/");
  await openMore(page, "Running");
  const zones = page.locator(".mantine-Card-root", { hasText: "Time in heart-rate zones" });
  await expect(zones).toContainText("Add your maximum heart rate");

  // Heart rate cycles through 140-149: against a maximum of 210, 140-146 is zone 2 (easy) and
  // 147-149 zone 3 (moderate).
  await updateProfile(page.request, { max_hr: 210 });
  await uploadRecording(page.request, "harbour-loop.gpx", gpxRun(twoDaysAgo()));
  await page.reload();
  await expect(zones).toContainText("Last four weeks: 70% easy, 30% moderate, 0% hard");
  await expect(zones).toContainText("maximum heart rate, 210 bpm)");
  await expect(zones.getByRole("img", { name: /heart-rate zones/ })).toBeVisible();
});
