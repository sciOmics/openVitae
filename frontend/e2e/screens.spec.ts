import { expect, test } from "./support/fixtures";
import { openSettings, openTab } from "./support/ui";

test("hiding screens you don't use, and showing one again from its own page", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Screens");
  const card = page.locator(".mantine-Card-root", { hasText: "Hide what you don't track" });
  // From the keyboard: at phone size the fixed header and tab bar can cover a switch.
  for (const name of ["Food", "Supplements"]) {
    await card.getByRole("switch", { name }).focus();
    await page.keyboard.press("Space");
  }
  await expect
    .poll(async () => (await (await page.request.get("/api/v1/profile")).json()).hidden_features)
    .toEqual(["food", "supplements"]);

  await openTab(page, "More");
  await expect(page.getByRole("link", { name: /^Journal/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Food/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Supplements/ })).toHaveCount(0);
  await openTab(page, "Home");
  await expect(page.getByText("Supplements today")).toHaveCount(0);

  // An old link still opens the screen, and says how to bring it back.
  await page.goto("/food");
  await expect(page.getByText("Food is hidden from the menus. Your data is kept.")).toBeVisible();
  await page.getByRole("button", { name: "Show it again" }).click();
  await expect(page.getByText(/is hidden from the menus/)).toHaveCount(0);
  await openTab(page, "More");
  await expect(page.getByRole("link", { name: /^Food/ })).toBeVisible();

  await page.getByRole("link", { name: "Show or hide screens" }).click();
  await expect(card.getByRole("switch", { name: "Supplements" })).not.toBeChecked();
  await expect(card.getByRole("switch", { name: "Food" })).toBeChecked();
});
