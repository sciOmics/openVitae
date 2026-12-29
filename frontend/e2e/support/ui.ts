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
