import { expect, test } from "./support/fixtures";
import { createSupplement } from "./support/api";

test("an app left open overnight moves on to the new day", async ({ page }) => {
  await createSupplement(page.request, { name: "Magnesium", dose: 200, unit: "mg" });
  // The browser's clock is faked: two minutes to midnight in its time zone (TIME_ZONE,
  // Auckland, on daylight time in October).
  await page.clock.install({ time: new Date("2026-10-10T23:58:00+13:00") });
  await page.goto("/");
  await page.getByRole("button", { name: "Magnesium: tap to log" }).click();
  const taken = page.getByRole("button", { name: "Magnesium: taken today, tap to undo" });
  await expect(taken).toBeVisible();

  // Past midnight the checklist is the new day's, so a tap logs again instead of undoing
  // yesterday's.
  await page.clock.fastForward("05:00");
  await page.getByRole("button", { name: "Magnesium: tap to log" }).click();
  await expect(taken).toBeVisible();
  const response = await page.request.get("/api/v1/supplements/intakes?start=2026-10-01");
  const intakes: { date: string }[] = await response.json();
  expect(intakes.map((intake) => intake.date).sort()).toEqual(["2026-10-10", "2026-10-11"]);
});
