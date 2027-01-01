import type { Page } from "@playwright/test";
import { createExercise, updateProfile } from "./support/api";
import { expect, test } from "./support/fixtures";
import { expectNoModal, openSettings, openTab, selectOption } from "./support/ui";

/** An empty workout with these exercises, one set each. */
async function startWith(page: Page, names: string[]): Promise<void> {
  await page.goto("/");
  await openTab(page, "Workouts");
  await page.getByRole("button", { name: "Empty workout" }).click();
  for (const name of names) {
    await page.getByRole("button", { name: "Add exercise" }).click();
    const picker = page.getByRole("dialog", { name: "Add exercise" });
    await picker.getByPlaceholder("Search exercises").fill(name);
    await picker.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await expectNoModal(page);
  }
}

const card = (page: Page, name: string) => page.getByRole("group", { name, exact: true });

test("each exercise rated its own way, with its own rest or none", async ({ page }) => {
  await createExercise(page.request, { name: "Zercher squat", load: "weight", effort: "rpe", rest_s: 45 });
  await createExercise(page.request, { name: "Yoke walk", load: "none", counts: "distance", rest_s: 0 });
  await startWith(page, ["Zercher squat", "Plank", "Yoke walk"]);

  // RPE, and its own 45 seconds of rest.
  await card(page, "Zercher squat").getByLabel("Reps").fill("10");
  await page.getByRole("button", { name: "Mark set 1 of Zercher squat done" }).click();
  const rpe = page.getByRole("group", { name: "How hard was set 1 of Zercher squat?" });
  await expect(rpe.getByRole("button", { name: "8.5" })).toBeVisible();
  await rpe.getByRole("button", { name: "8.5" }).click();
  await expect(card(page, "Zercher squat").getByText("RPE 8.5")).toBeVisible();
  await expect(page.getByText(/^Rest 0:4\d$/)).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();

  // A hold has no reps to leave: easy, moderate or hard.
  await card(page, "Plank").getByLabel("Time").fill("0:40");
  await page.getByRole("button", { name: "Mark set 1 of Plank done" }).click();
  const feel = page.getByRole("group", { name: "How hard was set 1 of Plank?" });
  await expect(feel.getByRole("button")).toHaveText(["Easy", "Moderate", "Hard"]);
  await feel.getByRole("button", { name: "Hard" }).click();
  await page.getByRole("button", { name: "Skip" }).click();

  // No rest after this one.
  await card(page, "Yoke walk").getByLabel("Metres").fill("20");
  await page.getByRole("button", { name: "Mark set 1 of Yoke walk done" }).click();
  await expect(page.getByText(/^Rest /)).toHaveCount(0);
});

test("no rating and no rest, for everything, from Settings", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Workouts");
  await selectOption(page, page.getByRole("combobox", { name: "How hard each set was" }), "None: sets aren't rated");
  await selectOption(page, page.getByRole("combobox", { name: "Rest after a set" }), "Off");
  await expect
    .poll(async () => {
      const profile = await (await page.request.get("/api/v1/profile")).json();
      return [profile.effort_scale, profile.rest_s];
    })
    .toEqual(["none", 0]);

  await startWith(page, ["Bench press"]);
  await card(page, "Bench press").getByLabel("Reps").fill("8");
  await page.getByRole("button", { name: "Mark set 1 of Bench press done" }).click();
  await expect(page.getByRole("button", { name: "Set 1 of Bench press done; tap to undo" })).toBeVisible();
  await expect(page.getByText("How hard?")).toHaveCount(0);
  await expect(page.getByRole("group", { name: /^How hard was/ })).toHaveCount(0);
  await expect(page.getByText(/^Rest /)).toHaveCount(0);
});

test("a workout paused and resumed keeps its rest for later", async ({ page }) => {
  await updateProfile(page.request, { rest_s: 120 });
  await startWith(page, ["Bench press"]);
  await card(page, "Bench press").getByLabel("Reps").fill("8");
  await page.getByRole("button", { name: "Mark set 1 of Bench press done" }).click();
  await expect(page.getByText(/^Rest [12]:\d\d$/)).toBeVisible();

  await page.getByRole("button", { name: "Pause workout" }).click();
  await expect(page.getByText(/· Paused$/)).toBeVisible();
  await expect(page.getByText(/^Rest /)).toHaveCount(0);
  // The clock stands still while paused.
  const clock = page.getByText(/^Started /);
  const before = await clock.textContent();
  await page.waitForTimeout(1500);
  await expect(clock).toHaveText(before!);

  await page.getByRole("button", { name: "Resume workout" }).click();
  await expect(page.getByText(/· Paused$/)).toHaveCount(0);
  await expect(page.getByText(/^Rest 1:\d\d$/)).toBeVisible();
});
