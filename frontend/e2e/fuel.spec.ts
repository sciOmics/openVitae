import { createActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { chooseSegment, expectNoModal, fillDuration, openMore, selectOption } from "./support/ui";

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

test("fuel taken on a long run: from the library and something else, with carbs an hour", async ({ page }) => {
  const run = await createActivity(page.request, {
    type: "run",
    date: localDate(-1),
    distance_m: 24_000,
    duration_s: 7200,
    extra: {},
  });
  const response = await page.request.post("/api/v1/fuel", {
    headers: { "X-Requested-With": "openvitae-e2e" },
    data: { category: "gel", brand: "Trailfuel", name: "Gel", flavor: "Lemon", carbs_g: 25, sodium_mg: 50 },
  });
  expect(response.ok()).toBe(true);

  await page.goto(`/activities/${run.id}`);
  const card = page.getByRole("region", { name: "Fuel" });
  await expect(card).toContainText("Nothing logged.");
  await card.getByRole("button", { name: "Add fuel" }).click();
  const dialog = page.getByRole("dialog", { name: "Add fuel" });
  await selectOption(page, dialog.getByRole("combobox", { name: "What" }), "Trailfuel Gel · Lemon");
  await dialog.getByLabel("Servings").fill("2");
  await fillDuration(dialog, "When, into it", "0:40");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog).toBeHidden();
  await expect(card).toContainText("0:40 · 2 × Trailfuel Gel · Lemon · 50 g carbs");

  await card.getByRole("button", { name: "Add fuel" }).click();
  await selectOption(page, dialog.getByRole("combobox", { name: "What" }), "Something else");
  await dialog.getByLabel("Name").fill("Banana");
  await dialog.getByLabel("Carbs").fill("28");
  // 75 minutes is 1 h 15.
  await fillDuration(dialog, "When, into it", "75");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(card).toContainText("1:15 · Banana · 28 g carbs");
  // 78 g over two hours.
  await expect(card).toContainText("78 g carbs (39 g an hour) · 100 mg sodium (50 mg an hour)");

  await card.getByRole("button", { name: "Remove Banana" }).click();
  await expect(card).not.toContainText("Banana");
});
