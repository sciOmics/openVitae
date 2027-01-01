import { createOwner, updateProfile } from "./support/api";
import { expect, test } from "./support/fixtures";
import { openSettings } from "./support/ui";

// The account is made here, without agreeing, as one made before there were terms.
test.use({ signedIn: false });

test("an account that hasn't agreed to the terms is asked once, before the app", async ({ page }) => {
  await createOwner(page.request, { acceptTerms: false });
  await updateProfile(page.request, { onboarded: true });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Before you go on" })).toBeVisible();
  await expect(page.getByText("not a medical device")).toBeVisible();
  await page.goto("/activities");
  await expect(page.getByRole("heading", { name: "Before you go on" })).toBeVisible();

  await page.getByRole("button", { name: "I understand, and agree" }).click();
  await expect(page.getByRole("heading", { name: "Activities" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Activities" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Before you go on" })).toHaveCount(0);

  // They stay to hand in Settings → About.
  await openSettings(page, "About");
  await page.getByRole("button", { name: "Disclaimer and terms" }).click();
  await expect(page.getByRole("dialog", { name: "Disclaimer and terms of use" })).toContainText("No liability");
});
