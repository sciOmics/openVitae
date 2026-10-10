import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import {
  chooseSegment,
  expectNoModal,
  expectToast,
  openMore,
  openTab,
  selectOption,
} from "./support/ui";

/** Adds a line for an exercise from the library, found by searching for its name. */
async function addExercise(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByPlaceholder("Search exercises").fill(name);
  // Each result is named by the exercise and its category, e.g. "Plank Core".
  await picker.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expectNoModal(page);
}

/** A numbered line of a template, or a set of a workout: "2. Lat pulldown". */
function line(page: Page, number: number): Locator {
  return page.locator(".mantine-Card-root").filter({ hasText: new RegExp(`^${number}\\. `) });
}

function templateCard(page: Page, name: string): Locator {
  return page.locator(".mantine-Card-root").filter({ has: page.getByText(name, { exact: true }) });
}

test("templates in a rotation, a logged workout and corrected sets", async ({ page }) => {
  await page.goto("/");
  await openMore(page, "Settings");
  await chooseSegment(page, "Lifting weights", "lb");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Profile saved");

  await openTab(page, "Workouts");
  await page.getByRole("link", { name: "New template" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Upper A");
  await page.getByRole("combobox", { name: "Rotation group" }).fill("Upper");
  // A pair of dumbbells, a cable stack position, and a timed hold.
  await addExercise(page, "Dumbbell shoulder press");
  await line(page, 1).getByLabel("Reps").fill("10");
  await line(page, 1).getByLabel("lb each").fill("30");
  await addExercise(page, "Lat pulldown");
  await line(page, 2).getByLabel("Reps").fill("12");
  await line(page, 2).getByLabel("Level").fill("#8");
  await addExercise(page, "Plank");
  await line(page, 3).getByLabel("Time").fill("0:45");

  // An exercise that isn't in the library yet, created from the picker.
  await page.getByRole("button", { name: "Add exercise" }).click();
  await page.getByPlaceholder("Search exercises").fill("Spider curl");
  await page.getByRole("button", { name: "Create “Spider curl”" }).click();
  const exerciseForm = page.getByRole("dialog", { name: "New exercise" });
  await expect(exerciseForm.getByLabel("Name", { exact: true })).toHaveValue("Spider curl");
  await selectOption(page, exerciseForm.getByRole("combobox", { name: "Category" }), "Pull");
  await selectOption(page, exerciseForm.getByRole("combobox", { name: "Equipment" }), "Dumbbell");
  await chooseSegment(exerciseForm, "Weights", "Pair");
  await exerciseForm.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(line(page, 4)).toContainText("4. Spider curl");
  await expect(line(page, 4).getByLabel("lb each")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Upper A saved");

  // A second template in the same rotation group.
  await page.getByRole("link", { name: "New template" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Upper B");
  await selectOption(page, page.getByRole("combobox", { name: "Rotation group" }), "Upper");
  await addExercise(page, "Lateral raise");
  await line(page, 1).getByLabel("Reps").fill("12");
  await line(page, 1).getByLabel("lb each").fill("15");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Upper B saved");

  // Neither has been done yet, so the first by name is up next.
  await expect(templateCard(page, "Upper A").getByText("Up next")).toBeVisible();
  await expect(templateCard(page, "Upper B").getByText("Up next")).toHaveCount(0);
  await templateCard(page, "Upper A").getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { name: "Upper A" })).toBeVisible();
  await expect(line(page, 1)).toContainText("Target: 10 × 30 lb each");
  await expect(line(page, 2)).toContainText("Target: 12 × #8");
  await expect(line(page, 3)).toContainText("Target: 0:45");

  await page.getByRole("button", { name: "Mark set 1 done" }).click();
  await expect(page.getByRole("button", { name: "Set 1 done; tap to undo" })).toBeVisible();
  await expect(page.getByText(/^Rest \d+:\d\d$/)).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();

  // A set can't be marked done without its count.
  await line(page, 2).getByLabel("Reps").fill("");
  await page.getByRole("button", { name: "Mark set 2 done" }).click();
  await expect(line(page, 2).getByText("Required")).toBeVisible();
  await line(page, 2).getByLabel("Reps").fill("12");
  await expect(line(page, 2).getByText("Required")).toHaveCount(0);
  await page.getByRole("button", { name: "Mark set 2 done" }).click();
  await page.getByRole("button", { name: "Mark set 3 done" }).click();
  await expect(page.getByText("3 of 4 sets done")).toBeVisible();

  // The set that isn't done is left out, after a warning.
  await page.getByRole("button", { name: "Finish workout" }).click();
  const warning = page.getByRole("alert").filter({ hasText: "1 set isn't marked done" });
  await warning.getByRole("button", { name: "Finish anyway" }).click();
  await expectToast(page, "Workout saved");
  const sets = page
    .locator(".mantine-Card-root")
    .filter({ has: page.getByText("Sets", { exact: true }) });
  await expect(sets).toContainText("1. Dumbbell shoulder press · 10 × 30 lb each");
  await expect(sets).toContainText("2. Lat pulldown · 12 × #8");
  await expect(sets).toContainText("3. Plank · 0:45");
  await expect(sets).not.toContainText("Spider curl");

  // Correcting the sets afterwards.
  await sets.getByRole("button", { name: "Edit sets" }).click();
  await expect(page.getByRole("heading", { name: "Edit sets: Upper A" })).toBeVisible();
  await line(page, 1).getByLabel("Reps").fill("8");
  await page.getByRole("button", { name: "Save sets" }).click();
  await expectToast(page, "Sets updated");
  await expect(sets).toContainText("1. Dumbbell shoulder press · 8 × 30 lb each");

  // Upper A was done today, so Upper B is next; Upper A now starts from what was done.
  await openTab(page, "Workouts");
  await expect(templateCard(page, "Upper B").getByText("Up next")).toBeVisible();
  await expect(templateCard(page, "Upper A").getByText("Up next")).toHaveCount(0);
  await templateCard(page, "Upper A").getByRole("button", { name: "Start" }).click();
  await expect(line(page, 1)).toContainText(/Last time \(.+\): 8 × 30 lb each/);
  await expect(line(page, 1).getByLabel("Reps")).toHaveValue("8");
  await page.getByRole("button", { name: "Discard" }).click();
  const confirm = page.getByRole("alert").filter({ hasText: "Discard this workout?" });
  await confirm.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("heading", { name: "Workouts" })).toBeVisible();

  await openTab(page, "Activities");
  await expect(page.getByRole("link", { name: /^Upper A/ })).toContainText("3 sets");
});
