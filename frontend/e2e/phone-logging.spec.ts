import { createTemplate, listExercises, updateProfile } from "./support/api";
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

  // Only once suggesting the next workout is turned on.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Upper A" })).toHaveCount(0);
  await updateProfile(page.request, { suggest_next: true });
  await page.reload();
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
  const duration = page.getByRole("group", { name: "Duration", exact: true });
  const minutes = duration.getByLabel("Minutes", { exact: true });
  // Separate boxes on the number keypad, which has no colon.
  await expect(minutes).toHaveAttribute("inputmode", "numeric");
  // 16px text, or iOS zooms into the field.
  await expect(minutes).toHaveCSS("font-size", "16px");

  // Minutes past 59 count on into hours: 90 minutes is 1:30:00.
  await minutes.fill("90");
  await expect(minutes).toHaveValue("90");
  await minutes.fill("52");
  await duration.getByLabel("Seconds", { exact: true }).fill("17");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Activity saved");
  const run = page.locator(".mantine-Card-root", { hasText: "This week" }).getByRole("link", { name: /^Run/ });
  await expect(run).toContainText("52:17");

  // A detail screen leads back up, for the installed app, which has no browser back button.
  await run.click();
  await page.getByRole("main").getByRole("link", { name: "Activities" }).click();
  await expect(page).toHaveURL(/\/activities$/);
});
