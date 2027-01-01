import type { Page } from "@playwright/test";
import {
  createPlanned,
  createTemplate,
  listExercises,
  listPlanned,
  listPlans,
  listRaces,
  logWorkout,
} from "./support/api";
import { dayLabel, localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { expectNoModal, expectToast, fillDuration, openMore, openTab, selectOption } from "./support/ui";

/** A planned workout's row in the plan or on Home, by its name. */
function workout(page: Page, name: string) {
  return page.getByRole("group", { name, exact: true });
}

test("races, planning workouts, logging one from the plan, and the plan on Home", async ({ page }) => {
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  await createTemplate(page.request, {
    name: "Upper A",
    activity_type: "strength",
    archived: false,
    items: [{ exercise_id: library.get("Push-up")!, reps: 15 }],
  });

  // A race, with its distance from a preset.
  await page.goto("/");
  await openMore(page, "Races");
  await expect(page.getByText("No races yet", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Add race" }).click();
  const raceForm = page.getByRole("dialog", { name: "Add race" });
  await raceForm.getByLabel("Name", { exact: true }).fill("Harbor 10K");
  await raceForm.getByLabel("Date").fill(localDate(20));
  await raceForm.getByRole("button", { name: "10K", exact: true }).click();
  await expect(raceForm.getByLabel("Distance (km)")).toHaveValue("10");
  await raceForm.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(page.getByText("In 20 days")).toBeVisible();
  const [race] = await listRaces(page.request);
  expect([race.distance_m, race.status, race.days_until]).toEqual([10_000, "registered", 20]);

  // A tempo run every week for three weeks, from Activities → Plan.
  await openTab(page, "Activities");
  await page.getByText("Plan", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Plan" })).toBeVisible();
  await expect(page.getByText("Harbor 10K")).toBeVisible(); // the next race, above the weeks
  await page.getByRole("button", { name: "Plan workout" }).click();
  const planForm = page.getByRole("dialog", { name: "Plan a workout" });
  await planForm.getByLabel("Date").fill(localDate(1));
  await planForm.getByLabel("Title").fill("Tempo");
  await planForm.getByLabel("Distance (km)").fill("8");
  await planForm.getByLabel("Repeat weekly").fill("3");
  await planForm.getByRole("button", { name: "Add 3 workouts" }).click();
  await expectNoModal(page);
  await expect(workout(page, "Tempo")).toHaveCount(3);
  const tempos = (await listPlanned(page.request)).filter((p) => p.title === "Tempo");
  expect(tempos.map((p) => [p.date, p.target_distance_m])).toEqual([
    [localDate(1), 8000],
    [localDate(8), 8000],
    [localDate(15), 8000],
  ]);

  // An easy run today, added with the day's own button, then logged from the plan.
  // Exactly: "Jan 1" is also the start of "Jan 15".
  await page.getByRole("button", { name: `Plan a workout on ${dayLabel(localDate(0))}`, exact: true }).click();
  await expect(planForm.getByLabel("Date")).toHaveValue(localDate(0));
  await planForm.getByLabel("Title").fill("Easy run");
  await planForm.getByLabel("Distance (km)").fill("5");
  await planForm.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await workout(page, "Easy run").getByRole("link", { name: "Log" }).click();
  await expect(page.getByRole("heading", { name: "Log activity" })).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Easy run");
  await expect(page.getByLabel("Date")).toHaveValue(localDate(0));
  await fillDuration(page, "Duration", "31:05");
  await page.getByLabel("Distance (km)").fill("5.2");
  await page.getByRole("button", { name: "Save" }).click();
  await expectToast(page, "Activity saved");
  await expect(page.getByRole("heading", { name: "Plan" })).toBeVisible(); // back where it started
  await expect(workout(page, "Easy run").getByText("Done")).toBeVisible();
  const [easy] = await listPlanned(page.request, { start: localDate(0), end: localDate(0) });
  expect([easy.status, easy.activity?.distance_m]).toEqual(["completed", 5200]);

  // Next week's tempo is skipped.
  await workout(page, "Tempo").nth(1).getByRole("button").first().click();
  const details = page.getByRole("dialog", { name: "Planned workout" });
  await details.getByRole("button", { name: "Skip" }).click();
  await expectNoModal(page);
  await expect(workout(page, "Tempo").nth(1).getByText("Skipped")).toBeVisible();

  // Today's strength workout from a template starts straight from the plan.
  await page.getByRole("button", { name: "Plan workout" }).click();
  await selectOption(page, planForm.getByRole("combobox", { name: "Type" }), "Strength training");
  await selectOption(page, planForm.getByRole("combobox", { name: "Template" }), "Upper A");
  await planForm.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await workout(page, "Upper A").getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { name: "Upper A" })).toBeVisible();
  await page.goto("/plan");
  await expect(workout(page, "Upper A").getByRole("link", { name: "Resume" })).toBeVisible();

  // A training plan aimed at the race; workouts planned while it's chosen belong to it.
  await page.getByRole("button", { name: "Plans" }).click();
  await page.getByRole("menuitem", { name: "New training plan" }).click();
  const trainingPlan = page.getByRole("dialog", { name: "New training plan" });
  await trainingPlan.getByLabel("Name", { exact: true }).fill("Base block");
  await trainingPlan.getByRole("combobox", { name: "Goal race" }).click();
  await page.getByRole("option", { name: /^Harbor 10K/ }).click();
  await trainingPlan.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(page.getByText("No workouts in this plan yet", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Plan workout" }).click();
  await planForm.getByLabel("Date").fill(localDate(3));
  await planForm.getByLabel("Title").fill("Hill repeats");
  await planForm.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(workout(page, "Hill repeats")).toBeVisible();
  await expect(workout(page, "Tempo")).toHaveCount(0); // only this plan's workouts
  const [plan] = await listPlans(page.request);
  expect([plan.goal_race?.name, plan.workout_count]).toEqual(["Harbor 10K", 1]);

  // Planned against done running distance, as a chart or a table.
  await page.goto("/plan");
  await expect(page.getByRole("img", { name: /Running distance per week/ })).toBeVisible();
  await page.getByText("Table", { exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Planned" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "5.2 km" })).toBeVisible();

  // Home shows today's plan and counts down to the race; a workout can be marked done there.
  await openTab(page, "Home");
  await expect(page.getByText("Today", { exact: true })).toBeVisible();
  await expect(workout(page, "Easy run").getByText("Done")).toBeVisible();
  await expect(page.getByRole("link", { name: "In 20 days" })).toBeVisible();
  await workout(page, "Upper A").getByRole("button").first().click();
  await page.getByRole("dialog", { name: "Planned workout" }).getByRole("button", { name: "Mark done" }).click();
  await expectNoModal(page);
  await expect(workout(page, "Upper A").getByText("Done")).toBeVisible();
});

test("a hard leg day the day before a long run is flagged on both", async ({ page }) => {
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  const legs = [library.get("Back squat")!, library.get("Back squat")!, library.get("Romanian deadlift")!];
  const lower = await createTemplate(page.request, {
    name: "Lower",
    activity_type: "strength",
    archived: false,
    items: legs.map((exercise_id) => ({ exercise_id, reps: 6 })),
  });
  // Last time it was hard.
  await logWorkout(page.request, {
    id: crypto.randomUUID(),
    type: "strength",
    title: "Lower",
    template_id: lower.id,
    date: localDate(-3),
    duration_s: 3000,
    rpe: 8,
    sets: lower.items.map((item) => ({ exercise_id: item.exercise.id, template_item_id: item.id, reps: 6, per_side: false })),
  });
  await createPlanned(page.request, [
    { date: localDate(1), time_of_day: "any", type: "strength", template_id: lower.id },
    { date: localDate(2), time_of_day: "any", type: "run", title: "Long run" },
    { date: localDate(4), time_of_day: "any", type: "run", title: "Easy run" },
  ]);

  await page.goto("/plan");
  await expect(workout(page, "Long run").getByText("Heavy legs the day before: Lower, effort 8 last time")).toBeVisible();
  await expect(workout(page, "Lower").getByText("Heavy legs the day before Long run")).toBeVisible();
  await expect(workout(page, "Easy run").getByText(/Heavy legs/)).toHaveCount(0);

  // Moved two days earlier, the leg day no longer clashes.
  await workout(page, "Lower").getByRole("button").first().click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Date").fill(localDate(0));
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(page.getByText(/Heavy legs/)).toHaveCount(0);
});
