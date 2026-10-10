import { createActivity, createMilestone } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { openMore } from "./support/ui";

test("martial arts: mat time per week, a new rank and the training since", async ({ page }) => {
  const sessions: [string, number, number][] = [
    // type, days ago, minutes
    ["bjj", 40, 90],
    ["bjj", 12, 60],
    ["bjj", 5, 75],
    ["muay_thai", 3, 60],
  ];
  for (const [type, days, minutes] of sessions) {
    await createActivity(page.request, { type, date: localDate(-days), duration_s: minutes * 60, extra: {} });
  }
  await createMilestone(page.request, {
    kind: "rank",
    title: "Starting rank",
    date: localDate(-200),
    activity_type: "bjj",
  });

  await page.goto("/");
  await openMore(page, "Martial arts");
  await expect(page.getByRole("heading", { name: "Martial arts" })).toBeVisible();
  await expect(page.getByRole("img", { name: /martial-arts training per week/ })).toBeVisible();
  const bjj = page.getByRole("region", { name: "Brazilian jiu-jitsu" });
  await expect(bjj.getByRole("button", { name: "Starting rank" })).toBeVisible();
  await expect(bjj).toContainText("3 sessions · 3h 45m on the mat since");

  // A new rank, from the discipline's card: the training since starts again from its day.
  await bjj.getByRole("button", { name: "New rank" }).click();
  const dialog = page.getByRole("dialog", { name: "New rank" });
  await dialog.getByLabel("Name").fill("Second rank");
  await dialog.getByLabel("Date", { exact: true }).fill(localDate(-20));
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(bjj.getByRole("button", { name: "Second rank" })).toBeVisible();
  await expect(bjj).toContainText("2 weeks");
  await expect(bjj).toContainText("2 sessions · 2h 15m on the mat since");
  // The one before, with how long it was held.
  await expect(bjj).toContainText("Before");
  await expect(bjj).toContainText(/held \d+ months/);

  const muayThai = page.getByRole("region", { name: "Muay Thai" });
  await expect(muayThai).toContainText("No rank recorded yet.");
});
