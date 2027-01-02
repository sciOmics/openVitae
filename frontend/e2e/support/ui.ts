/**
 * Steps shared by the specs, mostly for Mantine widgets whose markup needs a little help to
 * reach: selects that open a listbox, segmented controls under a plain label, toasts.
 */
import { expect, type Locator, type Page } from "@playwright/test";

type Tab = "Home" | "Activities" | "Workouts" | "Body" | "More";

/** Taps a tab in the phone tab bar along the bottom of the screen. */
export async function openTab(page: Page, tab: Tab): Promise<void> {
  await page.getByRole("contentinfo").getByRole("link", { name: tab, exact: true }).click();
}

/** Opens a screen listed under More: Supplements, Gear, Exercise library or Settings. */
export async function openMore(page: Page, screen: string): Promise<void> {
  await openTab(page, "More");
  await expect(page.getByRole("heading", { name: "More" })).toBeVisible();
  // Each entry is named by its label and description, e.g. "Gear Shoes and their mileage".
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`^${screen}`) })
    .click();
}

/** Opens a section of Settings, from More: "Profile and units", "Sign-in and security"… */
export async function openSettings(page: Page, section: string): Promise<void> {
  await openMore(page, "Settings");
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`^${section}`) })
    .click();
  await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
}

export async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
}

/** Picks an option of a Mantine Select, Autocomplete or MultiSelect, given its input. */
export async function selectOption(page: Page, input: Locator, option: string): Promise<void> {
  await input.click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** Picks an option of a Mantine SegmentedControl, found by the label above it. */
export async function chooseSegment(
  scope: Page | Locator,
  label: string,
  option: string,
): Promise<void> {
  // The label isn't linked to the control, so go from it to the wrapper around both.
  const field = scope.getByText(label, { exact: true }).locator("..");
  await field.getByText(option, { exact: true }).click();
}

/**
 * Checks that a toast says ``message``, then closes it: toasts sit at the top of the screen for
 * a few seconds, where they can cover the header's buttons.
 */
export async function expectToast(page: Page, message: string): Promise<void> {
  const toast = page.locator(".mantine-Notification-root", { hasText: message });
  await expect(toast).toBeVisible();
  // A DOM click rather than a pointer click: nothing else can receive it if the toast is
  // already fading out on its own.
  await toast.locator(".mantine-Notification-closeButton").dispatchEvent("click");
  await expect(toast).toBeHidden();
}

/** Waits for modals to finish fading out, since their overlay swallows clicks until then. */
export async function expectNoModal(page: Page): Promise<void> {
  await expect(page.locator(".mantine-Modal-overlay")).toHaveCount(0);
}

/**
 * Types a time into a time's separate boxes, the group named ``label``: "1:30:00" or "42:00"
 * where there are seconds, "1:50" (hours and minutes) where there aren't.
 */
export async function fillDuration(scope: Page | Locator, label: string, time: string): Promise<void> {
  const group = scope.getByRole("group", { name: label, exact: true });
  const box = (name: string) => group.getByLabel(name, { exact: true });
  const numbers = time.split(":").map(Number);
  if ((await box("Seconds").count()) === 0) {
    const [h, m] = numbers.length === 1 ? [0, numbers[0]] : numbers;
    await box("Hours").fill(h ? String(h) : "");
    await box("Minutes").fill(String(m));
    return;
  }
  const [h, m, s] = numbers.length === 3 ? numbers : numbers.length === 2 ? [0, ...numbers] : [0, 0, numbers[0]];
  if ((await box("Hours").count()) > 0) {
    await box("Hours").fill(h ? String(h) : "");
    await box("Minutes").fill(String(m));
  } else {
    await box("Minutes").fill(String(h * 60 + m));
  }
  await box("Seconds").fill(String(s));
}

/** What a time's boxes hold, as "h:mm:ss" / "m:ss" would read: e.g. ["1", "30", "0"]. */
export async function durationBoxes(scope: Page | Locator, label: string): Promise<string[]> {
  const group = scope.getByRole("group", { name: label, exact: true });
  // evaluateAll doesn't wait: wait for the boxes to be there first.
  await expect(group.getByRole("textbox").first()).toBeVisible();
  return group.getByRole("textbox").evaluateAll((boxes) => boxes.map((box) => (box as HTMLInputElement).value));
}
