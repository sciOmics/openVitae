import { expect, test } from "./support/fixtures";
import { openSettings } from "./support/ui";

// Nothing here reaches Garmin: the form is checked in the browser before anything is sent.
test("the Garmin Connect card explains linking and checks the form first", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Garmin Connect");
  const card = page.locator(".mantine-Card-root", { hasText: "Link Garmin Connect" });
  await expect(card.getByText(/no official access for individuals/)).toBeVisible();
  await expect(card.getByText(/isn't stored/)).toBeVisible();
  await card.getByRole("button", { name: "Link Garmin Connect" }).click();
  await expect(card.getByText("Your Garmin Connect email")).toBeVisible();
  await expect(card.getByText("Your Garmin Connect password")).toBeVisible();
});
