import { expect, test } from "./support/fixtures";
import { expectNoModal, openTab } from "./support/ui";

test("a workout left in progress can be cancelled from Workouts", async ({ page }) => {
  await page.goto("/");
  await openTab(page, "Workouts");
  await page.getByRole("button", { name: "Empty workout" }).click();
  await expect(page.getByRole("heading", { name: "Strength training" })).toBeVisible();
  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByPlaceholder("Search exercises").fill("Plank");
  await picker.getByRole("button", { name: /^Plank/ }).click();
  await expectNoModal(page);
  await page.getByRole("group", { name: "Plank", exact: true }).getByLabel("Time").fill("0:30");
  await page.getByRole("button", { name: "Mark set 1 of Plank done" }).click();

  // Left without finishing: Workouts offers it back, or to cancel it.
  await page.goto("/workouts");
  const banner = page.getByRole("alert").filter({ hasText: "Workout in progress" });
  await expect(page.getByRole("button", { name: "Empty workout" })).toBeDisabled();
  await banner.getByRole("button", { name: "Cancel" }).click();
  const confirm = page.getByRole("dialog", { name: "Cancel Strength training?" });
  await expect(confirm).toContainText("including the 1 set marked done");
  await confirm.getByRole("button", { name: "Cancel workout" }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Empty workout" })).toBeEnabled();

  await openTab(page, "Activities");
  await expect(page.getByRole("link", { name: /^Strength training/ })).toHaveCount(0);
});
