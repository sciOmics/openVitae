import { createActivity } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { chooseSegment, expectNoModal, openMore } from "./support/ui";

test("logging a symptom from the run it came from, then marking it over", async ({ page }) => {
  const run = await createActivity(page.request, {
    type: "run",
    title: "Hill repeats",
    date: localDate(-3),
    distance_m: 8000,
    extra: {},
  });

  await page.goto(`/activities/${run.id}`);
  const card = page.locator(".mantine-Card-root", { hasText: "Symptoms" });
  await expect(card.getByText("None from this activity.")).toBeVisible();
  await card.getByRole("button", { name: "Log one" }).click();
  const form = page.getByRole("dialog", { name: "Log a symptom" });
  await expect(form.getByLabel("Started")).toHaveValue(localDate(-3));
  await expect(form.getByRole("combobox", { name: "From an activity" })).toHaveValue(/^Hill repeats/);
  await form.getByRole("combobox", { name: "Where" }).fill("Left knee");
  await form.getByRole("slider").focus();
  await page.keyboard.press("ArrowRight"); // 3 → 4
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(card.getByText(/^Left knee pain · Day 4 · 4 of 10$/)).toBeVisible();

  await openMore(page, "Journal");
  const ongoing = page.locator(".mantine-Card-root", { hasText: "Ongoing" });
  // A symptom opens on what came before it; Edit opens its form.
  await ongoing.getByRole("link", { name: /Left knee pain/ }).click();
  await expect(page.getByRole("heading", { name: "Left knee pain" })).toBeVisible();
  await expect(page.getByText("The two weeks before it started")).toBeVisible();
  await expect(page.getByRole("link", { name: /Hill repeats/ })).toBeVisible();
  await page.getByRole("button", { name: "Edit" }).click();
  const details = page.getByRole("dialog", { name: "Symptom" });
  await details.getByLabel("Over by").fill(localDate(-1));
  await details.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(page.getByText(/ · 3 days$/)).toBeVisible();

  await openMore(page, "Journal");
  const past = page.locator(".mantine-Card-root", { hasText: "Past symptoms" });
  await expect(past.getByText(/· 3 days$/)).toBeVisible();
  await expect(page.getByText("Ongoing", { exact: true })).toHaveCount(0);

  // An illness has no body area to ask about.
  await page.getByRole("button", { name: "Log symptom" }).click();
  const another = page.getByRole("dialog", { name: "Log a symptom" });
  await chooseSegment(another, "What", "Illness");
  await expect(another.getByRole("combobox", { name: "Where" })).toHaveCount(0);
});

test("writing in the journal, then correcting an entry", async ({ page }) => {
  await page.goto("/symptoms"); // the old address leads to the journal
  await expect(page.getByRole("heading", { name: "Journal" })).toBeVisible();
  await page.getByRole("button", { name: "Write" }).click();
  const form = page.getByRole("dialog", { name: "New journal entry" });
  await expect(form.getByLabel("Day")).toHaveValue(localDate(0));
  await form.getByLabel("Entry").fill("Light-headed when turning quickly; 3 of 10");
  await form.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);

  const entries = page.getByRole("region", { name: "Entries" });
  await entries.getByText(/^Light-headed when turning quickly/).click();
  const edit = page.getByRole("dialog", { name: "Journal entry" });
  await edit.getByLabel("Entry").fill("Light-headed when turning quickly; 2 of 10");
  await edit.getByRole("button", { name: "Save" }).click();
  await expectNoModal(page);
  await expect(entries.getByText("Light-headed when turning quickly; 2 of 10")).toBeVisible();
});
