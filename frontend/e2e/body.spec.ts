import type { Locator, Page } from "@playwright/test";
import { addMeasurements, updateProfile } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { expectNoModal, expectToast, openSettings, openTab, selectOption } from "./support/ui";

const KG_PER_LB = 0.45359237;

/** Ten weeks of weigh-ins every other day up to yesterday, slowly trending down. */
async function seedWeighIns(page: Page): Promise<void> {
  const readings = [];
  for (let daysAgo = 70; daysAgo >= 2; daysAgo -= 2) {
    const progress = (70 - daysAgo) / 70;
    const noise = Math.sin(daysAgo) * 0.3;
    const date = localDate(-daysAgo);
    readings.push(
      { metric: "body_weight", value: round(74.8 - 2.2 * progress + noise, 2), date },
      { metric: "body_fat", value: round(22.9 - 1.4 * progress + noise / 2, 1), date },
    );
  }
  await addMeasurements(page.request, readings);
}

function round(value: number, decimals: number): number {
  return Number(value.toFixed(decimals));
}

/** A headline number above the chart, e.g. "Latest reading". */
function tile(page: Page, label: string): Locator {
  return page
    .locator(".mantine-SimpleGrid-root > .mantine-Paper-root")
    .filter({ has: page.getByText(label, { exact: true }) });
}

/** The number a tile shows. */
async function tileNumber(page: Page, label: string): Promise<number> {
  const text = await tile(page, label).innerText();
  return Number(/\n([\d.]+)/.exec(text)![1]);
}

/** Switches the chart and table to another metric. Its chip is a radio button with a label. */
async function showMetric(page: Page, name: string): Promise<void> {
  const chip = page.getByRole("radio", { name, exact: true });
  await page.locator(`label[for="${await chip.getAttribute("id")}"]`).click();
  await expect(chip).toBeChecked();
}

async function trackBody(page: Page): Promise<void> {
  await updateProfile(page.request, { weight_unit: "lb" });
  await page.goto("/");
  await openTab(page, "Body");
  await expect(page.getByText("No body weight readings yet.")).toBeVisible();
  await seedWeighIns(page);
  await page.reload();

  // Today's weigh-in: weight and body fat together, in pounds.
  const weighIn = page.locator(".mantine-Card-root", { hasText: "Weigh-in" });
  await weighIn.getByLabel("Weight (lb)").fill("159.4");
  await weighIn.getByLabel("Body fat (%)").fill("21.3");
  await weighIn.getByRole("button", { name: "Save weigh-in" }).click();
  await expectToast(page, "Weigh-in saved");
  await expect(tile(page, "Latest reading")).toContainText("159.4 lb");
  await expect(tile(page, "Trend")).toContainText(/\d+\.\d lb/);
  await expect(tile(page, "30-day change")).toContainText(/−\d+\.\d lb/);
  await expect(tile(page, "30-day change")).toContainText("In the trend");
  await expect(tile(page, "BMI")).toHaveCount(0);

  // BMI needs a height, and comes from the trend.
  await openSettings(page, "Profile and units");
  await page.getByLabel("Height (cm)").fill("180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Profile saved");
  await openTab(page, "Body");
  await expect(tile(page, "BMI")).toContainText("From the trend");
  const trendKg = (await tileNumber(page, "Trend")) * KG_PER_LB;
  expect(Math.abs((await tileNumber(page, "BMI")) - trendKg / 1.8 ** 2)).toBeLessThan(0.1);

  // Hovering the chart shows the reading and the trend at that point. Hover again if the
  // tooltip didn't come up, e.g. when the chart was still drawing or resizing.
  const chart = page.getByRole("img", { name: "Body weight readings and trend over time" });
  await expect(async () => {
    const box = (await chart.boundingBox())!;
    await chart.hover({ position: { x: box.width * 0.6, y: box.height / 2 } });
    await expect(chart.getByText("reading", { exact: true })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(chart.getByText("trend", { exact: true })).toBeVisible();
  // Each row has its value and its label in separate elements, e.g. "160.2 lb" and "reading".
  await expect(chart.locator("b").first()).toHaveText(/^\d+\.\d lb$/);

  await showMetric(page, "Body fat");
  await expect(tile(page, "Latest reading")).toContainText("21.3%");
  await expect(
    page.getByRole("img", { name: "Body fat readings and trend over time" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Add reading" }).click();
  const addForm = page.getByRole("dialog", { name: "Add a reading" });
  await selectOption(page, addForm.getByRole("combobox", { name: "What" }), "Resting heart rate");
  await addForm.getByLabel("Value (bpm)").fill("52");
  await addForm.getByRole("button", { name: "Save" }).click();
  await expectToast(page, "Reading saved");
  await expectNoModal(page);
  await showMetric(page, "Resting heart rate");
  await expect(tile(page, "Latest reading")).toContainText("52 bpm");

  // Correct today's weigh-in from the table, newest first.
  await showMetric(page, "Body weight");
  await page
    .getByRole("row", { name: /^Edit reading from/ })
    .first()
    .click();
  const editForm = page.getByRole("dialog", { name: "Edit body weight" });
  await expect(editForm.getByLabel("Value (lb)")).toHaveValue("159.4");
  await editForm.getByLabel("Value (lb)").fill("158.6");
  await editForm.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(tile(page, "Latest reading")).toContainText("158.6 lb");

  // The table lists the newest readings first, and more on request.
  const rows = page.getByRole("row", { name: /^Edit reading from/ });
  await expect(page.getByText(/^The newest 20 of \d+$/)).toBeVisible();
  await expect(rows).toHaveCount(20);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  expect(await rows.count()).toBeGreaterThan(20);
}

test("tracking body weight, body fat and resting heart rate", async ({ page }) => {
  await trackBody(page);
  await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "light");
});

test.describe("in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("tracking body weight, body fat and resting heart rate", async ({ page }) => {
    await trackBody(page);
    await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "dark");
  });
});
