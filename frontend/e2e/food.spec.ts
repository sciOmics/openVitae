import { addMeasurements } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

test("food: targets, a new food, the same again from recent, a quick entry, then less of it", async ({
  page,
}) => {
  await page.goto("/");
  await openMore(page, "Food");
  await expect(page.getByRole("heading", { name: "Food" })).toBeVisible();

  await page.getByRole("button", { name: "Targets" }).click();
  const targets = page.getByRole("dialog", { name: "Daily targets" });
  await targets.getByLabel("Calories").fill("2600");
  await targets.getByLabel("Protein").fill("140");
  await targets.getByRole("button", { name: "Save targets" }).click();
  await expect(targets).toBeHidden();
  await expect(page.getByText("of 2,600 kcal")).toBeVisible();

  // A new food, kept for next time.
  await page.getByRole("button", { name: "Add to breakfast" }).click();
  const add = page.getByRole("dialog", { name: "Add food" });
  await add.getByText("New food", { exact: true }).click();
  await add.getByLabel("Name").fill("Rolled oats");
  await add.getByLabel("Serving").fill("1/2 cup");
  await add.getByLabel("Calories").fill("152");
  await add.getByLabel("Protein").fill("5.4");
  await add.getByRole("button", { name: "Save and add" }).click();
  await expect(add).toBeHidden();
  const breakfast = page.getByRole("region", { name: "Breakfast" });
  await expect(breakfast).toContainText("Rolled oats");
  await expect(breakfast).toContainText("152 kcal");

  // The same food again, from the recent ones.
  await page.getByRole("button", { name: "Add to snacks" }).click();
  await add.getByRole("button", { name: /Rolled oats/ }).click();
  await add.getByLabel("Servings").fill("1.5");
  await add.getByRole("button", { name: "Add", exact: true }).click();
  const snacks = page.getByRole("region", { name: "Snacks" });
  await expect(snacks).toContainText("1.5 servings · 8.1 g protein");

  // A quick entry, without keeping a food.
  await page.getByRole("button", { name: "Add to lunch" }).click();
  await add.getByText("Quick", { exact: true }).click();
  await add.getByLabel("Name").fill("Burrito");
  await add.getByLabel("Calories").fill("830");
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("1,210 of 2,600 kcal")).toBeVisible();

  // Half of it, after all.
  await page.getByRole("region", { name: "Lunch" }).getByText("Burrito").click();
  const edit = page.getByRole("dialog", { name: "Burrito" });
  await edit.getByLabel("Servings").fill("0.5");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("795 of 2,600 kcal")).toBeVisible();
});

test("food: energy balance works out what's burned from what was eaten and the weight", async ({ page }) => {
  // Four weeks up to yesterday: 2,400 kcal on 24 of the days, weight down 0.2 kg a week, and
  // the watch saying 2,700 burned.
  for (let days = 1; days <= 28; days += 1) {
    if (days % 7 === 3) continue;
    const entry = { date: localDate(-days), meal: "dinner", name: "Dinner", calories: 2400 };
    const response = await page.request.post("/api/v1/food-entries", {
      data: entry,
      headers: { "X-Requested-With": "openvitae-e2e" },
    });
    expect(response.ok()).toBe(true);
  }
  await addMeasurements(page.request, [
    ...[91.5, 91.3, 91.1, 90.9].map((value, i) => ({ metric: "body_weight", value, date: localDate(-28 + 7 * i) })),
    ...Array.from({ length: 28 }, (_, i) => ({ metric: "energy_out", value: 2700, date: localDate(-1 - i) })),
  ]);
  await page.goto("/food");
  await page.getByRole("link", { name: /Energy balance/ }).click();
  await expect(page.getByRole("heading", { name: "Energy balance" })).toBeVisible();
  await expect(page.getByText("About 2,620 kcal a day")).toBeVisible();
  await expect(page.getByText("Your watch estimates 2,700 kcal.")).toBeVisible();
  await expect(page.getByRole("img", { name: /Calories eaten and burned/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Body weight trend/ })).toBeVisible();
});

test("food: a barcode finds your own food, and a lookup that can't be made says so", async ({ page }) => {
  const bar = { name: "Granola bar", serving: "1 bar", calories: 180, barcode: "4006381333931" };
  const made = await page.request.post("/api/v1/foods", { data: bar, headers: { "X-Requested-With": "openvitae-e2e" } });
  expect(made.ok()).toBe(true);

  await page.goto("/food");
  await page.getByRole("button", { name: "Add to breakfast" }).click();
  const add = page.getByRole("dialog", { name: "Add food" });
  await add.getByText("New food", { exact: true }).click();
  await add.getByLabel("Barcode").fill("4006381333931");
  await add.getByRole("button", { name: "Look up" }).click();
  await expect(add.getByText("1 bar: 180 kcal")).toBeVisible();
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("region", { name: "Breakfast" })).toContainText("Granola bar");

  // A barcode that isn't yours goes to Open Food Facts, which can't be reached in tests.
  await page.getByRole("button", { name: "Add to snacks" }).click();
  await add.getByText("New food", { exact: true }).click();
  await add.getByLabel("Barcode").fill("0012345678905");
  await add.getByRole("button", { name: "Look up" }).click();
  await expect(add.getByText(/Open Food Facts couldn't be reached/)).toBeVisible();

  // So can't USDA FoodData Central, for a search beyond your own foods.
  await add.getByText("Search", { exact: true }).click();
  await add.getByPlaceholder("Search your foods").fill("rice");
  await expect(add.getByText("None of your foods match.")).toBeVisible();
  await add.getByRole("button", { name: "Search USDA FoodData Central for “rice”" }).click();
  await expect(add.getByText(/USDA FoodData Central couldn't be reached/)).toBeVisible();
});
