import { addMeasurements, createActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { expectToast, openMore, selectOption } from "./support/ui";

test("charts: a metric and a training total over time, as a table, kept by name", async ({ page }) => {
  await addMeasurements(page.request, [
    { metric: "resting_hr", value: 53, date: localDate(-20) },
    { metric: "resting_hr", value: 49, date: localDate(-10) },
  ]);
  await createActivity(page.request, {
    type: "run",
    date: localDate(-9),
    distance_m: 8000,
    duration_s: 2700,
    extra: {},
  });
  await createActivity(page.request, { type: "bjj", date: localDate(-8), duration_s: 5400, extra: {} });

  await page.goto("/");
  await openMore(page, "Charts");
  await expect(page.getByRole("heading", { name: "Charts" })).toBeVisible();
  await selectOption(page, page.getByRole("combobox", { name: "Series 1" }), "Resting heart rate");
  await expect(page.getByRole("img", { name: "Resting heart rate" })).toBeVisible();

  // A second series starts as distance over all training; narrowed to runs it has its own
  // chart, since kilometres and beats a minute don't share an axis.
  await page.getByRole("button", { name: "Add a series" }).click();
  await expect(page.getByRole("img", { name: "Distance: all training" })).toBeVisible();
  await selectOption(page, page.getByRole("combobox", { name: "Series 2 training" }), "Run");
  await expect(page.getByRole("img", { name: "Distance: Run" })).toBeVisible();
  await expect(page).toHaveURL(/s=measurement%3Aresting_hr&s=training%3Adistance%3Atype%3Arun/);

  await page.getByText("Table", { exact: true }).click();
  await expect(page.getByRole("cell", { name: "49 bpm" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "8.0 km" })).toBeVisible();

  await page.getByRole("button", { name: "Save chart" }).click();
  const dialog = page.getByRole("dialog", { name: "Save this chart" });
  await dialog.getByLabel("Name").fill("Heart and running");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expectToast(page, "Chart saved");
  await expect(page.getByRole("heading", { name: "Heart and running" })).toBeVisible();

  // Kept: it comes back from the list, with both series.
  await page.goto("/charts");
  // The default, body weight, has no readings here.
  await expect(page.getByRole("combobox", { name: "Series 1" })).toHaveValue("Body weight");
  await expect(page.getByText("Nothing recorded in this period.")).toBeVisible();
  await page.getByRole("button", { name: "Heart and running" }).click();
  await expect(page.getByRole("img", { name: "Distance: Run" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Resting heart rate" })).toBeVisible();
});
