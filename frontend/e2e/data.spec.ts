import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { addMeasurements, listMeasurements } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { expectToast } from "./support/ui";

// Exports and imports are a desk job: a wide screen, with the sidebar instead of the tab bar.
test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

/** Sets one cell of a CSV file from an export, found by its column and its row's id. */
function setCell(csv: string, id: string, column: string, value: string): string {
  // These files hold plain values: no quotes, so splitting on commas is safe.
  expect(csv).not.toContain('"');
  const [header, ...rows] = csv.trimEnd().split("\n");
  const columns = header.split(",");
  const index = rows.findIndex((row) => row.split(",")[columns.indexOf("id")] === id);
  expect(index, `a row with id ${id}`).toBeGreaterThanOrEqual(0);
  const cells = rows[index].split(",");
  cells[columns.indexOf(column)] = value;
  rows[index] = cells.join(",");
  return [header, ...rows].join("\n") + "\n";
}

/** A CSV file from an export as text. Exports start with a byte-order mark, for Excel. */
function csvText(file: Uint8Array): string {
  return strFromU8(file).replace(/^\uFEFF/, "");
}

test("exporting, editing a value and importing it back; implausible values are refused", async ({
  page,
}) => {
  const [reading] = await addMeasurements(page.request, [
    { metric: "body_weight", value: 72.3, date: localDate(-2) },
    { metric: "body_fat", value: 21.3, date: localDate(-2) },
    { metric: "body_weight", value: 72.1, date: localDate(-1) },
  ]);

  const exported = await page.request.get("/api/v1/export");
  expect(exported.headers()["content-type"]).toBe("application/zip");
  const files = unzipSync(await exported.body());
  expect(Object.keys(files)).toEqual(
    expect.arrayContaining(["measurements.csv", "activities.csv", "manifest.json", "README.txt"]),
  );
  const measurements = csvText(files["measurements.csv"]);
  expect(measurements).toContain(`${reading.id},body_weight,72.3,`);
  files["measurements.csv"] = strToU8(setCell(measurements, reading.id, "value", "72.8"));

  await page.goto("/");
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await page.getByRole("main").getByRole("link", { name: /^Your data/ }).click();
  // "Import…" opens a file chooser through a hidden file input.
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "openvitae-export.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(zipSync(files)),
  });
  await expect(
    page.getByText("Preview of openvitae-export.zip. Nothing has been saved yet."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Import 1 change" }).click();
  await expectToast(page, "Imported 1 record");
  await expect(page.getByText("Imported 1 record from openvitae-export.zip.")).toBeVisible();
  const weights = await listMeasurements(page.request, "body_weight");
  expect(weights.map((m) => m.value).sort((a, b) => a - b)).toEqual([72.1, 72.8]);

  // A body weight of 1760 kg, say 176.0 typed without its decimal point: nothing is imported.
  const header = measurements.split("\n")[0];
  await fileInput.setInputFiles({
    name: "measurements.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`${header}\n,body_weight,1760,${localDate()},,,,manual,\n`),
  });
  const problems = page.getByRole("alert").filter({ hasText: "1 row has problems" });
  await expect(problems).toBeVisible();
  await expect(problems).toContainText("measurements.csv, line 2");
  await expect(page.getByRole("button", { name: /^Import \d/ })).toHaveCount(0);
});

test("weigh-ins from another app's file, with its columns checked and changed first", async ({ page }) => {
  const scale = [
    "Date;Weight (lb);Water (%);Body Fat %",
    `${localDate(-2)};181.4;54;21.8`,
    `${localDate(-1)};180.6;;`,
  ].join("\n");
  await page.goto("/settings/data");
  await page.getByRole("button", { name: "From another app…" }).click();
  const dialog = page.getByRole("dialog", { name: "From another app" });
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Choose a file…" }).click();
  await (await chooser).setFiles({ name: "scale.csv", mimeType: "text/csv", buffer: Buffer.from(scale) });

  // The guess: the date, weight in pounds and body fat; water is left out.
  await expect(dialog.getByText("The first 2 of 2 rows.")).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Date column" })).toHaveValue("Date");
  await expect(dialog.getByRole("combobox", { name: "What Weight (lb) holds" })).toHaveValue("Body weight");
  await expect(dialog.getByRole("combobox", { name: "Unit of Weight (lb)" })).toHaveValue("lb");
  await expect(dialog.getByRole("combobox", { name: "What Water (%) holds" })).toHaveValue("Leave out");
  await dialog.getByRole("button", { name: "Check" }).click();
  await expect(dialog.getByText(/Adds 3 readings/)).toBeVisible();

  // Body fat left out after all.
  await dialog.getByRole("combobox", { name: "What Body Fat % holds" }).click();
  await page.getByRole("option", { name: "Leave out" }).click();
  await dialog.getByRole("button", { name: "Check" }).click();
  await dialog.getByRole("button", { name: "Import 2 readings" }).click();
  await expectToast(page, "Imported 2 readings");
  const weights = await listMeasurements(page.request, "body_weight");
  expect(weights.map((w) => Math.round(w.value * 100) / 100).sort()).toEqual([81.92, 82.28]);
  expect(await listMeasurements(page.request, "body_fat")).toEqual([]);
});

test("activities from another app's file, with their kinds checked first", async ({ page }) => {
  const log = [
    "Activity Type,Date,Title,Distance,Calories,Time,Avg HR,Max HR,Total Ascent",
    `Running,${localDate(-3)} 06:45:10,Easy morning,8.15,540,00:47:21,129,,46.2`,
    `Strength Training,${localDate(-2)} 17:30:00,Upper,0.00,250,00:42:10,96,,--`,
    `Pickleball,${localDate(-1)} 18:00:00,Doubles,,301,01:02:03,,,`,
  ].join("\n");
  await page.goto("/settings/data");
  await page.getByRole("button", { name: "From another app…" }).click();
  const dialog = page.getByRole("dialog", { name: "From another app" });
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Choose a file…" }).click();
  await (await chooser).setFiles({ name: "activities.csv", mimeType: "text/csv", buffer: Buffer.from(log) });

  // Recognised as activities: the type, a duration written like a clock, distance in km.
  await expect(dialog.getByRole("radio", { name: "Activities" })).toBeChecked();
  await expect(dialog.getByRole("combobox", { name: "What Activity Type holds" })).toHaveValue("Type");
  await expect(dialog.getByRole("combobox", { name: "What Time holds" })).toHaveValue("Duration");
  await expect(dialog.getByRole("combobox", { name: "Unit of Time" })).toHaveValue("1:02:03");
  await expect(dialog.getByRole("combobox", { name: "What Running is" })).toHaveValue("Run");
  await expect(dialog.getByRole("combobox", { name: "What Pickleball is" })).toHaveValue("Other");
  await dialog.getByRole("combobox", { name: "What Strength Training is" }).click();
  await page.getByRole("option", { name: "Strength training" }).click();
  await dialog.getByRole("button", { name: "Check" }).click();
  await expect(dialog.getByText(/^Adds 3 activities/)).toBeVisible();
  await dialog.getByRole("button", { name: "Import 3 activities" }).click();
  await expectToast(page, "Imported 3 activities");
  const response = await page.request.get("/api/v1/activities");
  const activities: { type: string; duration_s: number }[] = await response.json();
  expect(activities.map((a) => [a.type, a.duration_s]).sort()).toEqual([
    ["other", 3723],
    ["run", 2841],
    ["strength", 2530],
  ]);
});
