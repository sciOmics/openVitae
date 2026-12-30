import { createTemplate, listExercises } from "./support/api";
import { expect, test } from "./support/fixtures";
import { expectNoModal, expectToast, openTab } from "./support/ui";

const VIDEO = "https://www.youtube.com/watch?v=ultWZbUMPL8";

test("a note on a template's exercise, shown while doing it", async ({ page }) => {
  await page.goto("/");
  await openTab(page, "Workouts");
  await page.getByRole("link", { name: "New template" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Legs with cues");
  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByPlaceholder("Search exercises").fill("Back squat");
  await picker.getByRole("button", { name: /^Back squat/ }).click();
  await expectNoModal(page);

  const first = page.locator(".mantine-Card-root").filter({ hasText: /^1\. / });
  await first.getByLabel("Reps").fill("5");
  await first.getByRole("button", { name: "Options for line 1" }).click();
  await page.getByRole("menuitem", { name: "Add a note" }).click();
  await first.getByLabel("Note").fill(`Bar on the traps, sit back. ${VIDEO}`);
  // A second set of it: the note goes with the copy, and shows once.
  await first.getByRole("button", { name: "Options for line 1" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Legs with cues saved");

  await page
    .locator(".mantine-Card-root", { hasText: "Legs with cues" })
    .getByRole("button", { name: "Start" })
    .click();
  const squat = page.getByRole("group", { name: "Back squat", exact: true });
  await expect(squat.getByText("Bar on the traps, sit back.")).toHaveCount(1);
  const link = squat.getByRole("link", { name: VIDEO });
  await expect(link).toHaveAttribute("href", VIDEO);
  await expect(link).toHaveAttribute("target", "_blank");
});

test("a routine's note shows with its step", async ({ page }) => {
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  await createTemplate(page.request, {
    name: "Evening stretch",
    activity_type: "mobility",
    archived: false,
    items: [
      { exercise_id: library.get("Child's pose")!, duration_s: 30, notes: "Knees wide, reach long" },
      { exercise_id: library.get("Dead bug")!, reps: 10 },
    ],
  });
  await page.goto("/");
  await openTab(page, "Workouts");
  await page
    .locator(".mantine-Card-root", { hasText: "Evening stretch" })
    .getByRole("button", { name: "Start" })
    .click();
  const routine = page.locator(".mantine-Card-root").first();
  await expect(routine.getByText("Child's pose", { exact: true })).toBeVisible();
  await expect(routine.getByText("Knees wide, reach long")).toBeVisible();
});
