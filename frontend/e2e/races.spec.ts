import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { durationBoxes, openMore, selectOption } from "./support/ui";

const H = { "X-Requested-With": "openvitae-e2e" };

test("races: a fueling plan from the fuel library, with a caffeine limit", async ({ page }) => {
  const race = { name: "Spring Half", date: localDate(40), distance_m: 21_097.5, goal_time_s: 6600, status: "registered" };
  expect((await page.request.post("/api/v1/races", { headers: H, data: race })).ok()).toBe(true);
  for (const gel of [
    { category: "gel", brand: "Trailfuel", name: "Gel", flavor: "Lemon", carbs_g: 25, sodium_mg: 50 },
    { category: "gel", brand: "Trailfuel", name: "Gel", flavor: "Cola", carbs_g: 25, sodium_mg: 50, caffeine_mg: 75 },
  ]) {
    expect((await page.request.post("/api/v1/fuel", { headers: H, data: gel })).ok()).toBe(true);
  }

  await page.goto("/");
  await openMore(page, "Races");
  await page.getByRole("button", { name: "Fueling plan" }).click();
  const dialog = page.getByRole("dialog", { name: "Fueling for Spring Half" });
  expect(await durationBoxes(dialog, "Expected time")).toEqual(["1", "50"]); // the goal time
  const products = dialog.getByRole("combobox", { name: "Products" });
  await selectOption(page, products, "Trailfuel Gel · Lemon · 25 g");
  await selectOption(page, products, "Trailfuel Gel · Cola · 25 g");
  await page.keyboard.press("Escape"); // close the list, not the dialog
  await dialog.getByLabel("Caffeine at most").fill("75");

  // Every 25 minutes from 0:30 until ten minutes from the finish, one caffeinated gel at most.
  await expect(dialog.getByText("0:30 · Trailfuel Gel · Lemon")).toBeVisible();
  await expect(dialog.getByText("0:55 · Trailfuel Gel · Cola")).toBeVisible();
  await expect(dialog.getByText("1:20 · Trailfuel Gel · Lemon")).toBeVisible();
  await expect(dialog.getByText("3 servings: 75 g carbs (41 g an hour)")).toBeVisible();
  await dialog.getByRole("button", { name: "Save plan" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Fueling plan: 60 g carbs an hour" })).toBeVisible();
});

test("a race block: switched on for one race, then its build-up week by week", async ({ page }) => {
  const race = { name: "Ridge 50K", date: localDate(30), distance_m: 50_000, status: "registered" };
  const created = await page.request.post("/api/v1/races", { headers: H, data: race });
  const { id } = await created.json();
  // Last weekend's back-to-back, and a long run planned for next week.
  for (const [days, minutes, km, climb] of [
    [-2, 150, 24, 900],
    [-1, 90, 14, 500],
  ]) {
    const run = {
      type: "trail_run",
      date: localDate(days),
      duration_s: minutes * 60,
      distance_m: km * 1000,
      elevation_gain_m: climb,
      extra: {},
    };
    expect((await page.request.post("/api/v1/activities", { headers: H, data: run })).ok()).toBe(true);
  }
  const planned = [{ date: localDate(8), time_of_day: "any", type: "run", title: "Long run", target_distance_m: 30_000 }];
  expect((await page.request.post("/api/v1/planned-workouts", { headers: H, data: planned })).ok()).toBe(true);

  await page.goto("/");
  await openMore(page, "Races");
  await expect(page.getByRole("link", { name: "Build-up" })).toHaveCount(0);
  await page.getByText("Ridge 50K").click();
  const form = page.getByRole("dialog", { name: "Edit Ridge 50K" });
  await form.getByRole("switch", { name: /Race block/ }).check({ force: true });
  await form.getByLabel("Weeks of build-up").fill("8");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();

  await page.getByRole("link", { name: "Build-up" }).click();
  await expect(page.getByRole("heading", { name: "Ridge 50K" })).toBeVisible();
  await expect(page.getByText(/^Week \d of 8$/)).toBeVisible();
  await expect(page.getByText(/^Taper starts in \d+ days?, on /)).toBeVisible();
  const rows = page.getByRole("row");
  await expect(rows).toHaveCount(9); // the header and eight weeks
  await expect(page.getByText("24.0 km")).toBeVisible();
  await expect(page.getByText("30 km planned")).toBeVisible();
  const block = await (await page.request.get(`/api/v1/races/${id}/block`)).json();
  expect(block.taper_days).toBe(21); // three weeks before a 50K
  // Each week the taper reaches is marked: three, or four when it starts midweek.
  const tapering = block.weeks.filter((w: { taper: boolean }) => w.taper).length;
  expect([3, 4]).toContain(tapering);
  await expect(page.getByText("Taper", { exact: true })).toHaveCount(tapering);
  expect(block.weeks.reduce((n: number, w: { back_to_backs: number }) => n + w.back_to_backs, 0)).toBe(1);
});
