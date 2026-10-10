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
