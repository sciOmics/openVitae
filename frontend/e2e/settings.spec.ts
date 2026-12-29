import { updateProfile } from "./support/api";
import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

test("Settings is a list of sections, each a page with the way back", async ({ page }) => {
  await updateProfile(page.request, { hidden_features: ["garmin"] });
  await page.goto("/");
  await openMore(page, "Settings");
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  const list = page.getByRole("main");
  for (const section of ["Profile and units", "Sign-in and security", "Your data", "About"]) {
    await expect(list.getByRole("link", { name: new RegExp(`^${section}`) })).toBeVisible();
  }
  // A hidden part of the app has no section either.
  await expect(list.getByRole("link", { name: /^Garmin Connect/ })).toHaveCount(0);

  await list.getByRole("link", { name: /^Sign-in and security/ }).click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await expect(page.getByRole("heading", { name: "Sign-in and security" })).toBeVisible();
  await expect(page.getByText("Password", { exact: true })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);

  // An address with no section, or a hidden one, lands on the list.
  for (const address of ["/settings/nothing-here", "/settings/garmin"]) {
    await page.goto(address);
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  }
});
