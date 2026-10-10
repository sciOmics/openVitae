import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openMore, selectOption } from "./support/ui";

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
  await expect(dialog.getByLabel("Expected time")).toHaveValue("1:50"); // the goal time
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
