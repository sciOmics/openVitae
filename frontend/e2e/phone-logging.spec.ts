import { createTemplate, listExercises } from "./support/api";
import { expect, test } from "./support/fixtures";
import { expectToast } from "./support/ui";

test("Home's Start button starts the next workout, and then resumes it", async ({ page }) => {
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  await createTemplate(page.request, {
    name: "Upper A",
    activity_type: "strength",
    rotation_group: "Upper",
    archived: false,
    items: [{ exercise_id: library.get("Push-up")!, reps: 15 }],
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Start Upper A" }).click();
  await expect(page).toHaveURL(/\/workouts\/session$/);
  await expect(page.getByRole("heading", { name: "Upper A" })).toBeVisible();

  // The workout has the screen to itself, no tab bar; the name at the top still goes Home, and
  // there the same button returns to the workout under way instead of starting anew.
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  await page.getByRole("link", { name: "openVitae" }).click();
  await expect(page.getByRole("button", { name: "Start Upper A" })).toHaveCount(0);
  await page.getByRole("link", { name: "Resume Upper A" }).click();
  await expect(page).toHaveURL(/\/workouts\/session$/);
});

test("a duration typed on the phone's number keypad, and the way back", async ({ page }) => {
  await page.goto("/activities/new");
  const duration = page.getByLabel("Duration");
  // The keypad with a dot: the plain number pad has no colon.
  await expect(duration).toHaveAttribute("inputmode", "decimal");
  // 16px text, or iOS zooms into the field.
  await expect(duration).toHaveCSS("font-size", "16px");

  // 48.5 could mean 48:05 or 48:30, so it isn't guessed.
  await duration.fill("48.5");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Use mm:ss or h:mm:ss")).toBeVisible();

  await duration.fill("52.17");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Activity saved");
  const run = page.locator(".mantine-Card-root", { hasText: "This week" }).getByRole("link", { name: /^Run/ });
  await expect(run).toContainText("52:17");

  // A detail screen leads back up, for the installed app, which has no browser back button.
  await run.click();
  await page.getByRole("main").getByRole("link", { name: "Activities" }).click();
  await expect(page).toHaveURL(/\/activities$/);
});
