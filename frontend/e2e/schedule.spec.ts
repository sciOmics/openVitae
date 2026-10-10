import type { Page } from "@playwright/test";
import { createActivity, createSlot, createTemplate, listExercises, listPlanned, listSchedule } from "./support/api";
import { localDate, weekdayIndex, weekdayName } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { chooseSegment, expectNoModal, openTab, selectOption } from "./support/ui";

function workout(page: Page, name: string) {
  return page.getByRole("group", { name, exact: true });
}

test("the weekly schedule suggests workouts, rotating templates, until the plan says otherwise", async ({
  page,
}) => {
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  for (const [name, exercise] of [
    ["Upper A", "Push-up"],
    ["Upper B", "Pull-up"],
  ]) {
    await createTemplate(page.request, {
      name,
      activity_type: "strength",
      rotation_group: "Upper",
      archived: false,
      items: [{ exercise_id: library.get(exercise)!, reps: 10 }],
    });
  }
  const today = weekdayIndex(localDate(0));
  const tomorrow = (today + 1) % 7;

  // Today: the Upper rotation in the morning. Tomorrow: an easy run.
  await page.goto("/");
  await openTab(page, "Activities");
  await page.getByText("Plan", { exact: true }).click();
  await page.getByRole("button", { name: "Plans" }).click();
  await page.getByRole("menuitem", { name: "Weekly schedule" }).click();
  await expect(page.getByRole("heading", { name: "Weekly schedule" })).toBeVisible();
  await page.getByRole("button", { name: `Add to ${weekdayName(today)}` }).click();
  const form = page.getByRole("dialog", { name: "Add to your week" });
  await selectOption(page, form.getByRole("combobox", { name: "Type" }), "Strength training");
  await selectOption(page, form.getByRole("combobox", { name: "Workout" }), "Upper (Upper A, Upper B)");
  await chooseSegment(form, "When", "Morning");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(page.getByText("Upper rotation")).toBeVisible();
  await page.getByRole("button", { name: `Add to ${weekdayName(tomorrow)}` }).click();
  await form.getByLabel("Title").fill("Easy");
  await form.getByLabel("Distance (km)").fill("6");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  const slots = await listSchedule(page.request);
  expect(slots.map((s) => [s.weekday, s.type, s.rotation_group]).sort()).toEqual(
    [
      [today, "strength", "Upper"],
      [tomorrow, "run", null],
    ].sort(),
  );

  // The plan shows today's next template, ready to start, and the run every week.
  await page.getByRole("link", { name: "Plan" }).click();
  await expect(page.getByRole("heading", { name: "Plan" })).toBeVisible();
  await expect(workout(page, "Upper A").getByRole("button", { name: "Start" })).toBeVisible();
  await expect(workout(page, "Easy").first()).toContainText("Weekly");
  expect(await workout(page, "Easy").count()).toBeGreaterThan(1);

  // Skipping tomorrow's run once leaves the following weeks alone.
  await workout(page, "Easy").first().getByRole("button").first().click();
  const suggestion = page.getByRole("dialog", { name: "From your weekly schedule" });
  await suggestion.getByRole("button", { name: "Skip this time" }).click();
  await expectNoModal(page);
  await expect(workout(page, "Easy").first().getByText("Skipped")).toBeVisible();
  await expect(workout(page, "Easy").nth(1)).toContainText("Weekly");
  const skipped = await listPlanned(page.request, { start: localDate(1), end: localDate(1) });
  expect(skipped.map((p) => [p.title, p.status])).toEqual([["Easy", "skipped"]]);

  // Yoga done outside the plan fulfils today's scheduled yoga.
  await createSlot(page.request, { weekday: today, time_of_day: "evening", type: "yoga" });
  await createActivity(page.request, {
    type: "yoga",
    date: localDate(0),
    title: "Evening flow",
    extra: {},
  });
  await page.reload();
  await expect(workout(page, "Yoga").getByText("Done")).toBeVisible();
  await expect(page.getByText("Unplanned")).toHaveCount(0);

  // Home offers the same, and starts the suggested template.
  await openTab(page, "Home");
  await expect(workout(page, "Yoga").getByText("Done")).toBeVisible();
  await workout(page, "Upper A").getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { name: "Upper A" })).toBeVisible();
});
