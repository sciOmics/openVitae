import type { Locator, Page } from "@playwright/test";
import { addMeasurements } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openSettings, openTab } from "./support/ui";

async function hiddenMetrics(page: Page): Promise<string[]> {
  return (await (await page.request.get("/api/v1/profile")).json()).hidden_metrics;
}

/** Ticks or unticks a box from the keyboard: at phone size the fixed header and tab bar can
 * cover one. */
async function flip(page: Page, scope: Locator, name: string): Promise<void> {
  await scope.getByRole("checkbox", { name, exact: true }).focus();
  await page.keyboard.press("Space");
}

test("turning off measurements you don't track, and one back on in Settings", async ({ page }) => {
  await addMeasurements(page.request, [{ metric: "waist", value: 84, date: localDate(-1) }]);
  await page.goto("/");
  await openTab(page, "Body");
  await expect(page.getByRole("radio", { name: "Waist", exact: true })).toBeAttached();

  await page.getByRole("button", { name: "Choose measurements" }).click();
  const sheet = page.getByRole("dialog", { name: "Measurements you track" });
  for (const name of ["Body fat", "Waist"]) await flip(page, sheet, name);
  await expect.poll(() => hiddenMetrics(page)).toEqual(["body_fat", "waist"]);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  // Gone from Body: the weigh-in asks for weight alone, and neither has a chip.
  const weighIn = page.locator(".mantine-Card-root", { hasText: "Weigh-in" });
  await expect(weighIn.getByLabel(/^Weight/)).toBeVisible();
  await expect(weighIn.getByLabel("Body fat (%)")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Body weight", exact: true })).toBeAttached();
  await expect(page.getByRole("radio", { name: "Waist", exact: true })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Body fat", exact: true })).toHaveCount(0);
  // From Home's body card too, though the reading is kept.
  await openTab(page, "Home");
  await expect(page.getByText("Body and recovery")).toHaveCount(0);

  // Settings has the same boxes: waist back on, with its reading.
  await openSettings(page, "Screens");
  const card = page.locator(".mantine-Card-root", { hasText: "Untick what you don't track" });
  await expect(card.getByRole("checkbox", { name: "Waist", exact: true })).not.toBeChecked();
  await expect(card.getByRole("checkbox", { name: "Body weight", exact: true })).toBeChecked();
  await flip(page, card, "Waist");
  await expect.poll(() => hiddenMetrics(page)).toEqual(["body_fat"]);
  await openTab(page, "Home");
  await expect(page.locator(".mantine-Card-root", { hasText: "Body and recovery" })).toContainText("84");
});

test("without body weight, Home has no weigh-in and Body starts on what's left", async ({ page }) => {
  await addMeasurements(page.request, [{ metric: "waist", value: 84, date: localDate(-1) }]);
  await page.goto("/");
  await expect(page.getByRole("group", { name: "Log quickly" }).getByText("Weigh-in")).toBeVisible();
  await openSettings(page, "Screens");
  const card = page.locator(".mantine-Card-root", { hasText: "Untick what you don't track" });
  await flip(page, card, "Body weight");
  await expect.poll(() => hiddenMetrics(page)).toEqual(["body_weight"]);

  await openTab(page, "Home");
  await expect(page.getByRole("group", { name: "Log quickly" }).getByText("Food")).toBeVisible();
  await expect(page.getByRole("group", { name: "Log quickly" }).getByText("Weigh-in")).toHaveCount(0);
  await openTab(page, "Body");
  await expect(page.getByLabel(/^Weight/)).toHaveCount(0);
  await expect(page.getByLabel("Body fat (%)")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Body fat", exact: true })).toBeChecked();
});
