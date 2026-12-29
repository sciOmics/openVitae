import { expect, test } from "./support/fixtures";
import { openSettings } from "./support/ui";

test("Settings shows the version, the licence and where the source code is", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "About");
  const card = page.locator(".mantine-Card-root", { hasText: "Source code" });
  await expect(card.getByText(/^openVitae \d+\.\d+/)).toBeVisible();
  await expect(card.getByText(/GNU Affero General Public License/)).toBeVisible();
  await expect(card.getByRole("link", { name: "Source code" })).toHaveAttribute(
    "href",
    "https://github.com/sciOmics/openVitae",
  );
});
