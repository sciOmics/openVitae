import { randomUUID } from "node:crypto";
import { listExercises, logWorkout } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

const LB = 0.45359237;

test("an exercise's records, progress chart and history", async ({ page }) => {
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  const bench = library.get("Dumbbell bench press")!;
  const plank = library.get("Plank")!;
  // Last week 45 lb dumbbells for 10, this week 50 lb for 8; and a longer plank.
  for (const [days, pounds, reps, hold] of [
    [-7, 45, 10, 30],
    [0, 50, 8, 45],
  ]) {
    await logWorkout(page.request, {
      id: randomUUID(),
      type: "strength",
      title: "Upper A",
      date: localDate(days),
      sets: [
        { exercise_id: bench, reps, load_kg: pounds * LB, load_unit: "lb", implements: 2, per_side: false },
        { exercise_id: plank, duration_s: hold, per_side: false },
      ],
    });
  }

  await page.goto("/");
  await openMore(page, "Exercise library");
  await page.getByRole("link", { name: /^Dumbbell bench press/ }).click();
  await expect(page.getByRole("heading", { name: "Dumbbell bench press" })).toBeVisible();
  // Epley: 50 × (1 + 8/30) beats 45 × (1 + 10/30).
  await expect(page.getByText("63.3 lb each", { exact: true })).toBeVisible();
  await expect(page.getByText("50 lb each × 8", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("img", { name: /Dumbbell bench press: estimated 1rm per workout/ })).toBeVisible();
  await page.getByText("Table", { exact: true }).click();
  await expect(page.getByRole("cell", { name: "45 lb each × 10" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "60 lb" })).toBeVisible(); // last week's estimate

  // A timed exercise shows its longest hold.
  await page.getByRole("link", { name: "Exercise library" }).click();
  await page.getByRole("link", { name: /^Plank/ }).click();
  await expect(page.getByText("Longest hold")).toBeVisible();
  await expect(page.getByText("0:45", { exact: true }).first()).toBeVisible();
});

test("strength trends: sets per week by kind, weeks in a row and new bests", async ({ page }) => {
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  const bench = library.get("Dumbbell bench press")!;
  const plank = library.get("Plank")!;
  for (const [days, pounds, hold] of [
    [-14, 40, 30],
    [-7, 45, 40],
    [0, 50, 50],
  ]) {
    await logWorkout(page.request, {
      id: randomUUID(),
      type: "strength",
      title: "Upper A",
      date: localDate(days),
      sets: [
        { exercise_id: bench, reps: 8, load_kg: pounds * LB, load_unit: "lb", implements: 2, per_side: false },
        { exercise_id: plank, duration_s: hold, per_side: false },
      ],
    });
  }

  await page.goto("/workouts");
  await page.getByRole("link", { name: "Trends" }).click();
  await expect(page.getByRole("heading", { name: "Strength trends" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Strength sets per week" })).toBeVisible();
  const kinds = page.getByRole("table");
  await expect(kinds.getByRole("row", { name: /^Push/ })).toContainText("1");
  const bests = page.locator(".mantine-Card-root", { hasText: "New bests" });
  await expect(bests.getByText("Heaviest 50 lb (was 45 lb)")).toBeVisible();
  await expect(bests.getByText("Longest hold 0:50 (was 0:40)")).toBeVisible();
});

