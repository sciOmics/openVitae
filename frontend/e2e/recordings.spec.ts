import { createActivity, updateProfile } from "./support/api";
import { dayLabel, localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { gpxRun, twoDaysAgo } from "./support/recordings";
import { durationBoxes, openTab } from "./support/ui";

async function importFiles(page: import("@playwright/test").Page, name: string, gpx: string) {
  await page.goto("/");
  await openTab(page, "Activities");
  await page.getByRole("button", { name: "Import" }).click();
  const dialog = page.getByRole("dialog", { name: "Import recordings" });
  await expect(dialog.getByRole("button", { name: "Choose files" })).toBeVisible();
  // "Choose files" opens a file chooser through a hidden file input.
  await dialog.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: "application/gpx+xml",
    buffer: Buffer.from(gpx),
  });
  return dialog;
}

test("importing a recording adds a run with the device's measurements", async ({ page }) => {
  await updateProfile(page.request, { max_hr: 190 });
  const start = twoDaysAgo();
  const day = localDate(0, start);
  const dialog = await importFiles(page, "harbour-loop.gpx", gpxRun(start));

  await expect(dialog.getByText("1 new activity")).toBeVisible();
  await expect(dialog.getByText("New", { exact: true })).toBeVisible();
  await dialog.getByRole("link", { name: `${dayLabel(day)} · Run` }).click();

  // The summary: the numbers, the route, charts along it, splits and heart-rate zones.
  await expect(page.getByRole("heading", { name: "Harbour loop" })).toBeVisible();
  await expect(page.getByText("3.60 km", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Route, north up" })).toBeVisible();
  for (const chart of ["Pace", "Heart rate", "Elevation"]) {
    await expect(page.getByRole("img", { name: `${chart} along the route` })).toBeVisible();
  }
  // Three whole kilometres and the last 600 m, under a header row.
  const splits = page.locator(".mantine-Card-root", { hasText: "Splits" });
  await expect(splits.getByRole("table").getByRole("row")).toHaveCount(5);
  await expect(page.getByText("Zone 3 · Aerobic")).toBeVisible();
  await expect(page.getByRole("link", { name: "harbour-loop.gpx" })).toBeVisible();
  // Its fastest stretches, each a record so far (it's the only run).
  const efforts = page.locator(".mantine-Card-root", { hasText: "Best efforts" });
  await expect(efforts.getByRole("row", { name: /^1 mile/ })).toContainText("8:56");
  await expect(efforts.getByText("Your best")).toHaveCount(3); // 400 m, 1 km and 1 mile

  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("combobox", { name: "Type" })).toHaveValue("Run");
  await expect(page.getByLabel("Title")).toHaveValue("Harbour loop");
  await expect(page.getByLabel("Distance (km)")).toHaveValue("3.6");
  expect(await durationBoxes(page, "Duration")).toEqual(["", "20", "0"]);

  await page.goto("/records");
  await expect(page.locator(".mantine-Card-root", { hasText: "1 km" })).toContainText("5:33");

  // The same file again changes nothing.
  await page.goto("/activities");
  await page.getByRole("button", { name: "Import" }).click();
  const again = page.getByRole("dialog", { name: "Import recordings" });
  await again.locator('input[type="file"]').setInputFiles({
    name: "copy.gpx",
    mimeType: "application/gpx+xml",
    buffer: Buffer.from(gpxRun(start)),
  });
  await expect(again.getByText("1 already imported")).toBeVisible();
});

test("a recording fills in the run you logged by hand and keeps your notes", async ({
  page,
}) => {
  const start = twoDaysAgo();
  const day = localDate(0, start);
  await createActivity(page.request, {
    type: "run",
    date: day,
    distance_m: 3550,
    rpe: 6,
    notes: "Windy along the water",
    extra: {},
  });

  const dialog = await importFiles(page, "watch.gpx", gpxRun(start));
  await expect(dialog.getByText("1 added to an activity you'd logged")).toBeVisible();
  await expect(dialog.getByText("Matched", { exact: true })).toBeVisible();
  await dialog.getByRole("link", { name: `${dayLabel(day)} · Run` }).click();

  await expect(page.getByText("3.60 km", { exact: true })).toBeVisible();
  await expect(page.getByText("RPE 6")).toBeVisible();
  await expect(page.getByText("Windy along the water")).toBeVisible();

  // Matched by mistake? Separating them again restores what was logged.
  await page.getByRole("button", { name: "Separate", exact: true }).click();
  await page.getByRole("button", { name: "Separate them" }).click();
  await expect(page.getByText("Separated.")).toBeVisible();
  await expect(page.getByText("3.55 km", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Run", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Open the recording" }).click();
  await expect(page.getByRole("heading", { name: "Harbour loop" })).toBeVisible();
  await expect(page.getByText("3.60 km", { exact: true })).toBeVisible();
});

test("files that aren't recordings are explained", async ({ page }) => {
  const dialog = await importFiles(page, "notes.gpx", "this is not xml");
  await expect(dialog.getByText("1 failed")).toBeVisible();
  await expect(dialog.getByText("This GPX file isn't valid XML")).toBeVisible();
});
