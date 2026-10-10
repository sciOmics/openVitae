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
