import { createTemplate, getWorkout, listExercises } from "./support/api";
import { expect, test } from "./support/fixtures";
import { openTab } from "./support/ui";

test("following a routine along with the timer, then saving it", async ({ page }) => {
  // The routine's timers run on a fake clock, so the test can skip ahead through them.
  await page.clock.install();
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  await createTemplate(page.request, {
    name: "Morning mobility",
    activity_type: "mobility",
    archived: false,
    items: [
      { exercise_id: library.get("Pigeon pose")!, duration_s: 30 }, // each side
      { exercise_id: library.get("Dead bug")!, reps: 10 }, // tapped off, no timer
      { exercise_id: library.get("Child's pose")!, duration_s: 20 },
      { exercise_id: library.get("Plank")! }, // no target: held as long as you like
    ],
  });

  await page.goto("/");
  await openTab(page, "Workouts");
  await page
    .locator(".mantine-Card-root", { hasText: "Morning mobility" })
    .getByRole("button", { name: "Start" })
    .click();
  // A mobility template opens one step at a time.
  await expect(page.getByRole("heading", { name: "Morning mobility" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Follow along" })).toBeChecked();
  const routine = page.locator(".mantine-Card-root").first();
  await expect(routine.getByText("Pigeon pose", { exact: true })).toBeVisible();
  await expect(routine.getByText("Left side")).toBeVisible();
  await expect(routine.getByText("0:30")).toBeVisible();

  // Count down the left side, with a pause that doesn't count.
  await routine.getByRole("button", { name: "Start" }).click();
  await page.clock.runFor(10_000);
  await expect(routine.getByText("0:20")).toBeVisible();
  await routine.getByRole("button", { name: "Pause" }).click();
  await page.clock.runFor(60_000);
  await expect(routine.getByText("Paused")).toBeVisible();
  await expect(routine.getByText("0:20")).toBeVisible();
  await routine.getByRole("button", { name: "Resume" }).click();
  await page.clock.runFor(20_000);

  // A few seconds to switch sides, then the right side starts by itself.
  await expect(routine.getByText("Switch sides")).toBeVisible();
  await expect(routine.getByText("Right side")).toBeVisible();
  await page.clock.runFor(5_000);
  await expect(routine.getByText("0:30")).toBeVisible();
  await page.clock.runFor(30_000);

  // Reps are tapped off.
  await expect(routine.getByText("1 of 4 done")).toBeVisible();
  await expect(routine.getByText("Dead bug", { exact: true })).toBeVisible();
  await expect(routine.getByText("10/side", { exact: true })).toBeVisible();
  await routine.getByRole("button", { name: "Done" }).click();

  // The next hold gets a get-ready countdown, which can be cut short.
  await expect(routine.getByText("Get ready")).toBeVisible();
  await expect(routine.getByText("Child's pose", { exact: true })).toBeVisible();
  await routine.getByRole("button", { name: "Start now" }).click();
  await page.clock.runFor(20_000);

  // A hold with no target runs as a stopwatch until it's stopped.
  await expect(routine.getByText("Plank", { exact: true })).toBeVisible();
  await expect(routine.getByText("No target", { exact: false })).toBeVisible();
  await routine.getByRole("button", { name: "Start" }).click();
  await page.clock.runFor(42_000);
  await expect(routine.getByText("0:42")).toBeVisible();
  await routine.getByRole("button", { name: "Stop" }).click();
  await expect(routine.getByText("All done")).toBeVisible();

  await page.getByRole("button", { name: "Finish workout" }).click();
  // The saved workout opens on its summary, with the sets as they were done.
  await expect(page.getByRole("heading", { name: "Morning mobility" })).toBeVisible();
  await expect(page.getByText("4. Plank")).toBeVisible();
  const activityId = page.url().split("/").pop()!;
  const workout = await getWorkout(page.request, activityId);
  expect(workout.activity.type).toBe("mobility");
  expect(workout.sets.map((s) => [s.exercise_name, s.duration_s ?? s.reps])).toEqual([
    ["Pigeon pose", 30],
    ["Dead bug", 10],
    ["Child's pose", 20],
    ["Plank", 42],
  ]);
});
