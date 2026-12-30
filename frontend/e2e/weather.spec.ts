import { createActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { expectToast, openSettings } from "./support/ui";

test("the weather found for an activity shows on it, and lookups are switched on in Settings", async ({
  page,
}) => {
  // As the weather lookup leaves it (the lookup itself needs Open-Meteo, so it isn't run here).
  const run = await createActivity(page.request, {
    type: "run",
    date: localDate(-1),
    distance_m: 6000,
    temperature_c: 5.2,
    extra: { weather: { code: 63, feels_like_c: 3.6, wind_speed_ms: 5, temperature_c: 5.2 } },
  });
  await page.goto(`/activities/${run.id}`);
  await expect(page.getByText("Weather: Rain · feels like 4°C · wind 18 km/h")).toBeVisible();

  await openSettings(page, "Profile and units");
  const lookups = page.getByRole("switch", { name: /Look up the weather/ });
  await expect(lookups).not.toBeChecked();
  // From the keyboard: at phone size the fixed header and tab bar can cover the switch.
  await lookups.focus();
  await page.keyboard.press("Space");
  await expect(lookups).toBeChecked();
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expectToast(page, "Profile saved");
  await page.reload();
  await expect(page.getByRole("switch", { name: /Look up the weather/ })).toBeChecked();
});
