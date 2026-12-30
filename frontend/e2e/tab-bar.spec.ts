import { expect, test } from "./support/fixtures";

// The phone's tab bar is one 64px row, each tab's icon and name in its middle (on an iPhone
// Mantine adds the home bar's room below that row; a test browser has no home bar).
test("on a phone, each tab sits in the middle of the tab bar", async ({ page }) => {
  await page.goto("/");
  const bar = page.locator(".mantine-AppShell-footer");
  const barBox = await bar.boundingBox();
  expect(barBox?.height).toBeCloseTo(64, 0);

  const tabs = bar.getByRole("link");
  await expect(tabs.first()).toBeVisible();
  for (const tab of await tabs.all()) {
    const icon = await tab.locator("svg").boundingBox();
    const label = await tab.locator("p").boundingBox();
    if (!barBox || !icon || !label) throw new Error("tab bar not laid out");
    const top = icon.y - barBox.y;
    const bottom = barBox.y + barBox.height - (label.y + label.height);
    expect(Math.abs(top - bottom)).toBeLessThan(4);
  }
});
