import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

// Screen files are fetched from the server here, not the offline cache, so one can go missing.
test.use({ serviceWorkers: "block" });

test("a screen whose file is gone after an update reloads, then offers a way out", async ({
  page,
  browserName,
}) => {
  await page.goto("/");
  let reloads = 0;
  page.on("load", () => reloads++);
  const settingsFile = "**/assets/SettingsPage-*.js";
  await page.route(settingsFile, (route) => route.fulfill({ status: 404, body: "Not found" }));
  await openMore(page, "Settings");
  // The app reloads once by itself; the file is still missing, so it says what to do.
  await expect(page.getByRole("heading", { name: "openVitae was updated" })).toBeVisible();
  expect(reloads).toBe(1);
  await expect(page.getByRole("link", { name: "Home", exact: true })).toBeVisible(); // the frame works

  // WebKit keeps a failed import for the tab's life, so Reload can't recover there; a fresh
  // tab (the installed app restarting) does.
  if (browserName === "webkit") return;
  await page.unroute(settingsFile);
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});
