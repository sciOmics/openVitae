import { expect, test } from "./support/fixtures";
import { chooseSegment, openSettings } from "./support/ui";

test("appearance: dark on this device, a theme that follows the account, colour per discipline", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await openSettings(page, "Appearance");
  const card = page.locator(".mantine-Card-root", { hasText: "Light or dark" });
  const html = page.locator("html");

  // Light or dark, kept on this device from the moment the app starts.
  await expect(html).toHaveAttribute("data-mantine-color-scheme", "light");
  await chooseSegment(card, "Light or dark", "Dark");
  await expect(html).toHaveAttribute("data-mantine-color-scheme", "dark");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#1B2120");

  // A theme, saved with the account.
  await card.getByRole("radio", { name: /Midnight/ }).click();
  await expect(card.getByRole("radio", { name: /Midnight/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0E0E14");
  const saved = async () => {
    const profile = await (await page.request.get("/api/v1/profile")).json();
    return [profile.theme, profile.discipline_colors];
  };
  await expect.poll(saved).toEqual(["midnight", true]);

  await expect(html).toHaveAttribute("data-discipline-colors", "");
  // From the keyboard: at phone size the fixed header and tab bar can cover a switch.
  await card.getByRole("switch", { name: "A colour per discipline" }).focus();
  await page.keyboard.press("Space");
  await expect(html).not.toHaveAttribute("data-discipline-colors");
  await expect.poll(saved).toEqual(["midnight", false]);

  await page.reload();
  await expect(html).toHaveAttribute("data-mantine-color-scheme", "dark");
  await expect(card.getByRole("radio", { name: /Midnight/ })).toHaveAttribute("aria-checked", "true");
  await expect(html).not.toHaveAttribute("data-discipline-colors");
  await chooseSegment(card, "Light or dark", "System");
  await expect(html).toHaveAttribute("data-mantine-color-scheme", "light");
});
