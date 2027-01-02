import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { chooseSegment, expectNoModal, expectToast, fillDuration, openSettings, openTab, selectOption } from "./support/ui";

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

/** A set's line in a workout: the ``number``th set of ``exercise``. */
function setLine(page: Page, exercise: string, number: number): Locator {
  return page
    .getByRole("group", { name: exercise, exact: true })
    .getByRole("group", { name: `Set ${number}`, exact: true });
}

function templateCard(page: Page, name: string): Locator {
  return page.locator(".mantine-Card-root").filter({ has: page.getByText(name, { exact: true }) });
}

test("templates in a rotation, a logged workout and corrected sets", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Profile and units");
  await chooseSegment(page, "Lifting weights", "lb");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Profile saved");
  // Suggesting the next workout is off until turned on.
  await openSettings(page, "Workouts");
  const suggest = page.getByRole("switch", { name: "Suggest the next workout" });
  await expect(suggest).not.toBeChecked();
  await suggest.click();
  await expect(suggest).toBeChecked();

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
  await fillDuration(line(page, 3), "Time", "0:45");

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
  // A card per exercise, a line per set: the targets beside the weight and reps to do.
  const press = page.getByRole("group", { name: "Dumbbell shoulder press", exact: true });
  await expect(press).toContainText("Targets from the template");
  await expect(setLine(page, "Dumbbell shoulder press", 1)).toContainText("30 × 10");
  await expect(setLine(page, "Dumbbell shoulder press", 1).getByLabel("lb each")).toHaveValue("30");
  await expect(setLine(page, "Lat pulldown", 1)).toContainText("#8 × 12");
  await expect(setLine(page, "Plank", 1)).toContainText("0:45");
  // The tab bar makes way for Finish.
  await expect(page.getByRole("link", { name: "Workouts" })).toHaveCount(0);

  await page.getByRole("button", { name: "Mark set 1 of Dumbbell shoulder press done" }).click();
  await expect(page.getByRole("button", { name: "Set 1 of Dumbbell shoulder press done; tap to undo" })).toBeVisible();
  // How hard it was: the choices open under the set just ticked, and close once one is picked.
  const howHard = setLine(page, "Dumbbell shoulder press", 1).getByRole("group", {
    name: "How hard was set 1 of Dumbbell shoulder press?",
  });
  await howHard.getByRole("button", { name: "Easy" }).click();
  await expect(howHard).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "How hard set 1 of Dumbbell shoulder press was: Easy; tap to change" }),
  ).toBeVisible();
  await expect(page.getByText(/^Rest \d+:\d\d$/)).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();

  // A set can't be marked done without its count.
  await setLine(page, "Lat pulldown", 1).getByLabel("Reps").fill("");
  await page.getByRole("button", { name: "Mark set 1 of Lat pulldown done" }).click();
  await expect(setLine(page, "Lat pulldown", 1).getByText("Reps first")).toBeVisible();
  await setLine(page, "Lat pulldown", 1).getByLabel("Reps").fill("12");
  await expect(setLine(page, "Lat pulldown", 1).getByText("Reps first")).toHaveCount(0);
  await page.getByRole("button", { name: "Mark set 1 of Lat pulldown done" }).click();
  await setLine(page, "Lat pulldown", 1).getByRole("button", { name: "To failure" }).click();
  // Rating is optional: the plank isn't, and can be rated later.
  await page.getByRole("button", { name: "Mark set 1 of Plank done" }).click();
  await page.getByRole("button", { name: "Skip" }).click();

  // A set too many, slid away; and one more of the press, taken out and put back.
  await page.getByRole("button", { name: "Options for Plank" }).click();
  await page.getByRole("menuitem", { name: "Add a set" }).click();
  await expect(setLine(page, "Plank", 2)).toBeVisible();
  // Mid-screen, clear of the Finish bar.
  await setLine(page, "Plank", 2).evaluate((line) => line.scrollIntoView({ block: "center" }));
  const extra = await setLine(page, "Plank", 2).boundingBox();
  await page.mouse.move(extra!.x + extra!.width - 20, extra!.y + 12);
  await page.mouse.down();
  await page.mouse.move(extra!.x + extra!.width - 120, extra!.y + 14, { steps: 4 });
  await page.mouse.move(extra!.x + 20, extra!.y + 14, { steps: 4 });
  await page.mouse.up();
  await expect(setLine(page, "Plank", 2)).toHaveCount(0);
  await expectToast(page, "Set 2 of Plank removed");
  await page.getByRole("button", { name: "Delete set 1 of Spider curl" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "Spider curl", exact: true })).toHaveCount(0);
  await page
    .locator(".mantine-Notification-root", { hasText: "Set 1 of Spider curl removed" })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(setLine(page, "Spider curl", 1)).toBeVisible();
  await expect(page.getByText("3 of 4 sets done")).toBeVisible();

  // The set that isn't done is left out, after a warning.
  await page.getByRole("button", { name: "Finish workout" }).click();
  const warning = page.getByRole("alert").filter({ hasText: "1 set isn't marked done" });
  await warning.getByRole("button", { name: "Finish anyway" }).click();
  await expectToast(page, "Workout saved");
  const sets = page
    .locator(".mantine-Card-root")
    .filter({ has: page.getByText("Sets", { exact: true }) });
  await expect(sets).toContainText("1. Dumbbell shoulder press · 10 × 30 lb each · Easy");
  await expect(sets).toContainText("2. Lat pulldown · 12 × #8 · To failure");
  await expect(sets).toContainText("3. Plank · 0:45");
  await expect(sets).not.toContainText("0:45 ·");
  await expect(sets).not.toContainText("Spider curl");

  // Correcting the sets afterwards.
  await sets.getByRole("button", { name: "Edit sets" }).click();
  await expect(page.getByRole("heading", { name: "Edit sets: Upper A" })).toBeVisible();
  await setLine(page, "Dumbbell shoulder press", 1).getByLabel("Reps").fill("8");
  await page.getByRole("button", { name: "Save sets" }).click();
  await expectToast(page, "Sets updated");
  await expect(sets).toContainText("1. Dumbbell shoulder press · 8 × 30 lb each · Easy");

  // Upper A was done today, so Upper B is next; Upper A now starts from what was done.
  await openTab(page, "Workouts");
  await expect(templateCard(page, "Upper B").getByText("Up next")).toBeVisible();
  await expect(templateCard(page, "Upper A").getByText("Up next")).toHaveCount(0);
  await templateCard(page, "Upper A").getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("group", { name: "Dumbbell shoulder press", exact: true })).toContainText(
    /Last time: \w{3}, \w{3} \d+/,
  );
  await expect(setLine(page, "Dumbbell shoulder press", 1)).toContainText("30 × 8");
  await expect(setLine(page, "Dumbbell shoulder press", 1).getByLabel("Reps")).toHaveValue("8");
  // How hard last time was says what to aim for.
  await expect(page.getByRole("group", { name: "Dumbbell shoulder press", exact: true })).toContainText(
    "Easy last time: try 35 lb",
  );
  await expect(page.getByRole("group", { name: "Lat pulldown", exact: true })).toContainText(
    "To failure last time: stay at this level until it feels better",
  );
  await expect(page.getByRole("group", { name: "Plank", exact: true })).not.toContainText("last time:");
  // Last time's weight done again: a step up is a tap away.
  await page.getByRole("button", { name: "Add 5 lb to the set left" }).click();
  await expect(setLine(page, "Dumbbell shoulder press", 1).getByLabel("lb each")).toHaveValue("35");
  // Cancelled from the top of the screen: asked first, and nothing is saved.
  await page.getByRole("main").getByRole("button", { name: "Cancel workout" }).click();
  const confirm = page.getByRole("dialog", { name: "Cancel Upper A?" });
  await expect(confirm).toContainText("Nothing is saved.");
  await confirm.getByRole("button", { name: "Keep going" }).click();
  await expectNoModal(page);
  await page.getByRole("main").getByRole("button", { name: "Cancel workout" }).click();
  await confirm.getByRole("button", { name: "Cancel workout" }).click();
  await expect(page.getByRole("heading", { name: "Workouts" })).toBeVisible();
  await expect(page.getByText("Workout in progress")).toHaveCount(0);

  await openTab(page, "Activities");
  await expect(page.getByRole("link", { name: /^Upper A/ })).toContainText("3 sets");
});
