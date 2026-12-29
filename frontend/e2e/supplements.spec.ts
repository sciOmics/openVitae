import type { Page } from "@playwright/test";
import { addIntake, createSupplement, listSupplements } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { chooseSegment, expectNoModal, openMore, openTab, selectOption } from "./support/ui";

function supplementCard(page: Page, name: string) {
  return page.locator(".mantine-Card-root").filter({ has: page.getByText(name, { exact: true }) });
}

test("adding supplements, ticking one off on the home screen, streaks and history", async ({
  page,
}) => {
  await page.goto("/");
  await openMore(page, "Supplements");

  await page.getByRole("button", { name: "Add supplement" }).click();
  const form = page.getByRole("dialog", { name: "Add supplement" });
  await form.getByLabel("Name", { exact: true }).fill("Creatine");
  await form.getByLabel("Usual dose").fill("5");
  await expect(form.getByRole("combobox", { name: "Unit" })).toHaveValue("g");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);

  await page.getByRole("button", { name: "Add supplement" }).click();
  await form.getByLabel("Name", { exact: true }).fill("Protein shake");
  await form.getByLabel("Usual dose").fill("1");
  await form.getByRole("combobox", { name: "Unit" }).clear();
  await selectOption(page, form.getByRole("combobox", { name: "Unit" }), "scoop");
  await chooseSegment(form, "When", "Training days");
  await form.getByLabel("Protein per dose (g)").fill("25");
  await form.getByLabel("Calories per dose").fill("120");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(supplementCard(page, "Creatine")).toContainText("5 g daily");
  await expect(supplementCard(page, "Protein shake")).toContainText(
    "1 scoop on training days · 25 g protein · 120 kcal",
  );

  // Creatine was also taken on the two days before today.
  const creatine = (await listSupplements(page.request)).find((s) => s.name === "Creatine")!;
  for (const daysAgo of [2, 1]) {
    await addIntake(page.request, { supplement_id: creatine.id, date: localDate(-daysAgo) });
  }

  await openTab(page, "Home");
  const checklist = page.locator(".mantine-Card-root", { hasText: "Supplements today" });
  const row = checklist.getByRole("button", { name: /^Creatine:/ });
  await expect(row).toHaveAttribute("aria-pressed", "false");
  await expect(row).toContainText("2-day streak");
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await expect(row).toContainText("3-day streak");
  // Tapping again undoes it, for a slip of the finger.
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "false");
  await expect(row).toContainText("2-day streak");
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await expect(row).toContainText("3-day streak");
  await expect(checklist.getByRole("button", { name: /^Protein shake:/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  await checklist.getByRole("link", { name: "Manage" }).click();
  await expect(supplementCard(page, "Creatine")).toContainText("3-day streak");
  await expect(supplementCard(page, "Creatine")).toContainText("Taken on 3 of the last 28 days");
  await expect(supplementCard(page, "Protein shake")).toContainText(
    "Taken on 0 of the last 28 days",
  );
});

test("supplements: scanning one you have logs it, and a new barcode starts a new one", async ({ page }) => {
  await createSupplement(page.request, { name: "Whey protein", dose: 1, unit: "scoop", barcode: "5012345678900" });
  // A camera and barcode reader that see whichever barcode the test holds up.
  await page.addInitScript(() => {
    const held = window as unknown as { heldBarcode: string; BarcodeDetector: unknown };
    held.heldBarcode = "5012345678900";
    held.BarcodeDetector = class {
      static async getSupportedFormats() {
        return ["ean_13", "ean_8", "upc_a", "upc_e"];
      }
      async detect() {
        return [{ rawValue: held.heldBarcode }];
      }
    };
    // WebKit doesn't keep a replaced navigator.mediaDevices.getUserMedia, and may have no
    // mediaDevices at all: put the fake where it looks.
    const camera = async () => document.createElement("canvas").captureStream();
    if (navigator.mediaDevices) {
      MediaDevices.prototype.getUserMedia = camera;
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: camera, configurable: true });
    } else {
      Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: camera }, configurable: true });
    }
    HTMLMediaElement.prototype.play = () => Promise.resolve();
  });
  await page.goto("/");
  const checklist = page.locator(".mantine-Card-root", { hasText: "Supplements today" });
  await checklist.getByRole("button", { name: "Scan a supplement" }).click();
  await expect(page.getByText("Whey protein: 1 scoop logged")).toBeVisible();
  await expect(checklist.getByRole("button", { name: /^Whey protein:/ })).toHaveAttribute("aria-pressed", "true");

  // One that isn't yours, which Open Food Facts can't be asked about here.
  await page.evaluate(() => {
    (window as unknown as { heldBarcode: string }).heldBarcode = "0012345678905";
  });
  await checklist.getByRole("button", { name: "Scan a supplement" }).click();
  const form = page.getByRole("dialog", { name: "Add supplement" });
  await expect(form.getByText(/Open Food Facts couldn't be reached.*fill in the rest/)).toBeVisible();
  await expect(form.getByLabel("Barcode")).toHaveValue("0012345678905");
  await form.getByLabel("Name", { exact: true }).fill("Magnesium");
  await form.getByLabel("Usual dose").fill("2");
  await form.getByRole("combobox", { name: "Unit" }).clear();
  await form.getByRole("combobox", { name: "Unit" }).fill("capsules");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(checklist.getByRole("button", { name: /^Magnesium:/ })).toContainText("2 capsules");
});
