import { createActivity, getActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import {
  chooseSegment,
  expectNoModal,
  expectToast,
  openMore,
  openSettings,
  openTab,
  selectOption,
} from "./support/ui";

test("logging a run in default shoes and a BJJ session, then editing and deleting", async ({
  page,
}) => {
  // Pounds for body weight must leave distances in kilometres.
  await page.goto("/");
  await openSettings(page, "Profile and units");
  await chooseSegment(page, "Body weight", "lb");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Profile saved");

  // Shoes with some distance on them already, picked by default for runs.
  await openMore(page, "Gear");
  await page.getByRole("button", { name: "Add gear" }).click();
  const gearForm = page.getByRole("dialog", { name: "Add gear" });
  await gearForm.getByLabel("Name", { exact: true }).fill("Daily Trainer 3");
  await gearForm.getByLabel("Starting distance (km)").fill("100");
  await selectOption(page, gearForm.locator(".mantine-MultiSelect-input"), "Run");
  await gearForm.getByRole("heading", { name: "Add gear" }).click(); // closes the option list
  await gearForm.getByRole("button", { name: "Save" }).click();
  await expectToast(page, "Daily Trainer 3 saved");
  await expectNoModal(page);
  await expect(page.getByText("100.0 km of 500 km")).toBeVisible();

  await openTab(page, "Activities");
  await page.getByRole("link", { name: "Log activity" }).click();
  await expect(page.getByRole("combobox", { name: "Type" })).toHaveValue("Run");
  await expect(page.getByRole("combobox", { name: "Gear" })).toHaveValue("Daily Trainer 3");
  await page.getByLabel("Duration").fill("42:00");
  await page.getByLabel("Distance (km)").fill("7");
  await expect(page.getByText("Pace 6:00 /km")).toBeVisible();
  await page.getByRole("button", { name: "6", exact: true }).click();
  await expect(page.getByText("Effort: 6 (Hard)")).toBeVisible();
  await selectOption(page, page.getByRole("combobox", { name: "Terrain" }), "Road");
  await page.getByRole("combobox", { name: "Location" }).fill("Riverside Park");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Activity saved");

  // Distance and shoes don't apply to BJJ, so their fields go away.
  await page.getByRole("link", { name: "Log activity" }).click();
  await selectOption(page, page.getByRole("combobox", { name: "Type" }), "Brazilian jiu-jitsu");
  await expect(page.getByLabel("Distance (km)")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Gear" })).toHaveCount(0);
  await page.getByLabel("Duration").fill("1:30:00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Activity saved");

  const thisWeek = page.locator(".mantine-Card-root", { hasText: "This week" });
  await expect(thisWeek).toContainText("2 activities · 7.0 km · 2h 12m");
  const run = thisWeek.getByRole("link", { name: /^Run/ });
  await expect(run).toContainText("42:00 · 7.00 km · 6:00 /km");
  await expect(run).toContainText("RPE 6");
  const bjj = thisWeek.getByRole("link", { name: /^Brazilian jiu-jitsu/ });
  await expect(bjj).toContainText("1:30:00");

  // An activity opens on its summary; Edit opens the form.
  await run.click();
  await expect(page.getByRole("heading", { name: "Run", exact: true })).toBeVisible();
  await expect(page.getByText("Road · Daily Trainer 3 · Riverside Park")).toBeVisible();
  await expect(page.getByText("RPE 6")).toBeVisible();
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit activity" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Location" })).toHaveValue("Riverside Park");
  await page.getByLabel("Distance (km)").fill("7.5");
  await expect(page.getByText("Pace 5:36 /km")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Activity saved");
  // Saving goes back to the activity.
  await expect(page.getByText("7.50 km")).toBeVisible();
  await expect(page.getByText("5:36 /km")).toBeVisible();

  await openTab(page, "Activities");
  await bjj.click();
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete it" }).click();
  await expectToast(page, "Activity deleted");
  await expect(thisWeek).toContainText("1 activity · 7.5 km · 42m");
  await expect(bjj).toHaveCount(0);

  // The shoes' distance follows the run's corrected distance.
  await openMore(page, "Gear");
  await expect(page.getByText("107.5 km of 500 km")).toBeVisible();
  await expect(page.getByText(/^1 activity · last used/)).toBeVisible();
});

test("activities: half a year at a time, earlier on request, and a search through them all", async ({
  page,
}) => {
  await createActivity(page.request, { type: "run", date: localDate(-3), title: "Tempo run", extra: {} });
  await createActivity(page.request, {
    type: "run",
    date: localDate(-300),
    title: "Old trail run",
    notes: "Muddy, lost a shoe",
    extra: {},
  });

  await page.goto("/activities");
  await expect(page.getByRole("link", { name: /^Tempo run/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Old trail run/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Show earlier" }).click();
  await expect(page.getByRole("link", { name: /^Old trail run/ })).toBeVisible();
  // Nothing before that.
  await expect(page.getByRole("button", { name: "Show earlier" })).toHaveCount(0);

  // A search goes back as far as there is, through titles, notes and places.
  await page.reload();
  await page.getByRole("searchbox", { name: "Search activities" }).fill("muddy shoe");
  await expect(page.getByRole("link", { name: /^Old trail run/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Tempo run/ })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search activities" }).fill("muddy bike");
  await expect(page.getByText("Nothing matches.")).toBeVisible();
});

test("editing only the notes leaves the distance and start time as they were", async ({ page }) => {
  const run = await createActivity(page.request, {
    type: "run",
    date: localDate(-1),
    start_time: "07:31:42",
    distance_m: 10_012.345,
    extra: {},
  });
  await page.goto(`/activities/${run.id}/edit`);
  await page.getByLabel("Notes").fill("Felt good");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Activity saved");
  const saved = await getActivity(page.request, run.id);
  expect(saved.notes).toBe("Felt good");
  expect(saved.distance_m).toBe(10_012.345);
  expect(saved.start_time).toBe("07:31:42");
});
