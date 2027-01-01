import { addMeasurements, createActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { chooseSegment, expectNoModal, fillDuration, openMore, selectOption } from "./support/ui";

test("goals of each kind with their progress, and milestones with the training since", async ({
  page,
}) => {
  // Body fat falling over half a year, readings far enough apart for the trend to follow.
  await addMeasurements(page.request, [
    { metric: "body_fat", value: 28.4, date: localDate(-180) },
    { metric: "body_fat", value: 26.1, date: localDate(-120) },
    { metric: "body_fat", value: 22.8, date: localDate(-60) },
  ]);
  await createActivity(page.request, {
    type: "run",
    date: localDate(-10),
    distance_m: 10_200,
    duration_s: 52 * 60,
    extra: {},
  });
  for (const [days, minutes] of [
    [-90, 90],
    [-30, 60],
  ]) {
    await createActivity(page.request, {
      type: "bjj",
      date: localDate(days),
      duration_s: minutes * 60,
      extra: {},
    });
  }

  await page.goto("/");
  await openMore(page, "Goals and milestones");
  await expect(page.getByRole("heading", { name: "Goals" })).toBeVisible();
  const form = page.getByRole("dialog", { name: "New goal" });

  // Two body-fat goals: one the trend has reached, one it's on its way to.
  for (const target of ["24.7", "22.6"]) {
    await page.getByRole("button", { name: "Add goal" }).click();
    await selectOption(page, form.getByRole("combobox", { name: "Measurement" }), "Body fat");
    await form.getByLabel("Target (%)").fill(target);
    await form.getByLabel("Counting from").fill(localDate(-200));
    await form.getByRole("button", { name: "Save" }).click();
    await expectNoModal(page);
  }
  const reached = page.locator(".mantine-Card-root", { hasText: "Body fat: at most 24.7%" });
  await expect(reached.getByText(/^Achieved /)).toBeVisible();
  const onTheWay = page.locator(".mantine-Card-root", { hasText: "Body fat: at most 22.6%" });
  await expect(onTheWay.getByText(/^Now 22\.8% · from 28\.4% · 0\.2% to go$/)).toBeVisible();
  await expect(onTheWay.getByRole("progressbar", { name: /^9\d% of the way$/ })).toBeVisible();

  // A 10K time, fed by any run at least that long.
  await page.getByRole("button", { name: "Add goal" }).click();
  await chooseSegment(form, "Kind", "Run");
  await form.getByRole("button", { name: "10K", exact: true }).click();
  await fillDuration(form, "In (time)", "50:00");
  await form.getByLabel("Counting from").fill(localDate(-30));
  await form.getByLabel("By").fill(localDate(40));
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  const run = page.locator(".mantine-Card-root", { hasText: "10.0 km in 50:00" });
  await expect(run.getByText("40 days left")).toBeVisible();
  await expect(run.getByText("Best 50:59 · 0:59 to go")).toBeVisible(); // 52:00 over 10.2 km

  // A lift with nothing logged yet.
  await page.getByRole("button", { name: "Add goal" }).click();
  await chooseSegment(form, "Kind", "Lift");
  await form.getByRole("combobox", { name: "Exercise" }).fill("Dumbbell bench");
  await page.getByRole("option", { name: "Dumbbell bench press" }).click();
  await form.getByLabel("Estimated 1RM (kg)").fill("30");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  const lift = page.locator(".mantine-Card-root", { hasText: "Dumbbell bench press" });
  await expect(lift.getByText("Nothing logged toward it yet")).toBeVisible();

  // A promotion, with the training since it.
  await page.getByRole("button", { name: "Add milestone" }).click();
  const milestone = page.getByRole("dialog", { name: "New milestone" });
  await milestone.getByLabel("Name").fill("Blue belt");
  await selectOption(page, milestone.getByRole("combobox", { name: "Training" }), "Brazilian jiu-jitsu");
  await milestone.getByLabel("Date", { exact: true }).fill(localDate(-100));
  await milestone.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(page.getByText("2 sessions · 2.5 h of Brazilian jiu-jitsu since")).toBeVisible();
});
