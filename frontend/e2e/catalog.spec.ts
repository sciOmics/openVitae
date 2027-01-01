import { expect, test } from "./support/fixtures";
import { expectNoModal, fillDuration, openSettings, openTab, selectOption } from "./support/ui";

test("adding your own activity type and measurement, then using them", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Your own types and measurements");
  const card = page.locator(".mantine-Card-root", { hasText: "For anything the built-in lists" });

  await card.getByRole("button", { name: "Add" }).first().click();
  const typeForm = page.getByRole("dialog", { name: "New activity type" });
  await typeForm.getByLabel("Name").fill("Rock climbing");
  await typeForm.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(card.getByText(/^Rock climbing · Other$/)).toBeVisible();

  await card.getByRole("button", { name: "Add" }).nth(1).click();
  const metricForm = page.getByRole("dialog", { name: "New measurement" });
  await metricForm.getByLabel("Name").fill("Ferritin");
  await metricForm.getByLabel("Unit").fill("ng/mL");
  await metricForm.getByLabel("Decimals").fill("0");
  await metricForm.getByLabel("Lowest reading").fill("1");
  await metricForm.getByLabel("Highest reading").fill("1000");
  await metricForm.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(card.getByText(/^Ferritin · ng\/mL, 1 to 1000$/)).toBeVisible();

  // The new type can be logged.
  await openTab(page, "Activities");
  await page.getByRole("link", { name: "Log activity" }).click();
  await selectOption(page, page.getByRole("combobox", { name: "Type" }), "Rock climbing");
  await fillDuration(page, "Duration", "1:30:00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Rock climbing").first()).toBeVisible();

  // The new measurement can be recorded, in its own unit.
  await openTab(page, "Body");
  await page.getByText("Ferritin", { exact: true }).click();
  await page.getByRole("button", { name: "Add reading" }).click();
  const reading = page.getByRole("dialog", { name: "Add a reading" });
  await expect(reading.getByRole("combobox", { name: "What" })).toHaveValue("Ferritin");
  await reading.getByLabel("Value (ng/mL)").fill("85");
  await reading.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(page.getByText("85 ng/mL").first()).toBeVisible();
});
