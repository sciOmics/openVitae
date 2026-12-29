import { expect, test } from "./support/fixtures";
import { expectNoModal } from "./support/ui";

test("pasting notes into the library, then a class plan run on the mat", async ({ page }) => {
  await page.goto("/martial-arts/techniques");
  await page.getByRole("button", { name: "Paste notes" }).click();
  const paste = page.getByRole("dialog", { name: "Paste notes" });
  await paste.getByLabel("Notes").fill(
    [
      "Standing Wrestling:",
      "  Collar Tie: elbow on the chest, slightly flared toward the middle",
      "  Snatch Single [INTERMEDIATE]",
      "https://www.youtube.com/shorts/d5nPSniDbJk",
      "Side Control Top:",
      "[BASIC]",
      "Americana",
    ].join("\n"),
  );
  await expect(paste.getByText("5 entries", { exact: true })).toBeVisible();
  await paste.getByRole("button", { name: "Add 5 entries" }).click();
  await expect(paste.getByText("Added 5 entries.")).toBeVisible();
  await paste.getByRole("button", { name: "Done" }).click();
  await expectNoModal(page);

  // Positions start folded; searching opens what matches.
  await expect(page.getByRole("link", { name: /^Standing Wrestling/ })).toBeVisible();
  await page.getByLabel("Find a technique").fill("snatch");
  await page.getByRole("link", { name: /^Snatch Single/ }).click();
  await expect(page.getByRole("heading", { name: "Snatch Single" })).toBeVisible();
  await expect(page.getByText("Intermediate")).toBeVisible();
  await expect(page.getByRole("link", { name: "YouTube short" })).toBeVisible();

  // A plan from session notes: the heading that names a library entry links to it.
  await page.goto("/martial-arts/plans/new");
  await page.getByRole("button", { name: "Paste notes" }).click();
  const notes = page.getByRole("dialog", { name: "Paste notes" });
  await notes.getByRole("textbox").fill("Collar Tie:\n\nGo in with both arms\nShoulder post\n\nSnap Down Drill:\n\nPush, they push back, pull down");
  await notes.getByRole("button", { name: "Add blocks" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Collar Tie and Snap Down Drill");
  const second = page.getByRole("region", { name: "Block 2" });
  await expect(second.getByRole("combobox", { name: "From the library" })).toHaveValue(/^Collar Tie/);
  await page.getByRole("button", { name: "Save plan" }).click();

  await expect(page.getByRole("heading", { name: "Collar Tie and Snap Down Drill" })).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByLabel("Time on the mat")).toBeVisible();
  await page.getByRole("checkbox", { name: "Done: Collar Tie" }).check();
  await page.getByLabel("Note on Collar Tie").fill("Same side leg back");
  await expect(page.getByText("1 of 3 done")).toBeVisible();
  await page.getByRole("button", { name: "Finish" }).click();
  const log = page.getByRole("dialog", { name: "Log the session" });
  await expect(log.getByText("1 of 3 blocks count as covered")).toBeVisible();
  await log.getByRole("button", { name: "Save" }).click();

  // The session's page lists what it covered, and the technique counts it.
  const covered = page.getByRole("region", { name: "Techniques" });
  await expect(covered.getByRole("link", { name: "Collar Tie" })).toBeVisible();
  await expect(covered.getByText("Same side leg back")).toBeVisible();
  await covered.getByRole("link", { name: "Collar Tie" }).click();
  await expect(page.getByText("Practiced in 1 session")).toBeVisible();
  await expect(page.getByRole("region", { name: "Sessions" }).getByText("Collar Tie and Snap Down Drill")).toBeVisible();
});
