import { expect, test } from "./support/fixtures";
import { chooseSegment, expectNoModal, openMore, selectOption } from "./support/ui";

test("keeping a fuel library", async ({ page }) => {
  await page.goto("/");
  await openMore(page, "Fuel");
  await expect(page.getByText("Keep track of the gels", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Add fuel" }).click();
  const form = page.getByRole("dialog", { name: "Add fuel" });
  await form.getByLabel("Brand").fill("Trailfuel");
  await form.getByLabel("Name", { exact: true }).fill("Energy gel");
  await form.getByLabel("Flavour").fill("Ginger");
  await form.getByLabel("Serving").fill("1 gel");
  await form.getByLabel("Carbs (g)").fill("25");
  await form.getByLabel("Sodium (mg)").fill("50");
  await form.getByLabel("Caffeine (mg)").fill("75");
  // Tap the fourth star (each star is the label of a radio kept out of view).
  const fourth = await form.getByRole("radio", { name: "4", exact: true }).getAttribute("id");
  await form.locator(`label[for="${fourth}"]`).click();
  await chooseSegment(form, "Buy again?", "Yes");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);

  await page.getByRole("button", { name: "Add fuel" }).click();
  await selectOption(page, form.getByRole("combobox", { name: "Kind" }), "Drink mixe");
  await form.getByLabel("Name", { exact: true }).fill("Electrolyte mix");
  await form.getByLabel("Sodium (mg)").fill("600");
  await chooseSegment(form, "Buy again?", "No");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);

  const gel = page.getByRole("button", { name: /Trailfuel Energy gel · Ginger/ });
  await expect(gel).toContainText("Per 1 gel: 25 g carbs · 50 mg sodium · 75 mg caffeine");
  await expect(gel.getByText("Buy again")).toBeVisible();
  await expect(gel.getByLabel("Rated 4 of 5")).toBeVisible();

  // Filter by kind.
  await page.getByText("Drink mixes", { exact: true }).click();
  await expect(gel).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Electrolyte mix/ })).toContainText("Not again");
});
