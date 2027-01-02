import { expect, test } from "./support/fixtures";
import { createTechnique } from "./support/api";
import { chooseSegment, expectNoModal, fillDuration, selectOption } from "./support/ui";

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

test("a system chains techniques, is drilled, and goes into a class plan", async ({ page }) => {
  const guard = await createTechnique(page.request, { name: "Closed guard", kind: "position" });
  await createTechnique(page.request, { name: "Armbar", parent_id: guard.id, notes: "Climb the legs high" });
  await createTechnique(page.request, { name: "Triangle", parent_id: guard.id });

  await page.goto("/martial-arts/techniques?tab=systems");
  await expect(page.getByText(/Chain techniques into a system/)).toBeVisible();
  await page.getByRole("link", { name: "New system" }).click();
  await page.getByLabel("Name").fill("Closed guard attack chain");
  await selectOption(page, page.getByRole("combobox", { name: "Starts from" }), "Closed guard");
  const first = page.getByRole("region", { name: "Step 1" });
  await expect(first.getByLabel("What leads here")).toHaveCount(0);
  await selectOption(page, first.getByRole("combobox", { name: "Technique" }), "Armbar (Closed guard)");
  const second = page.getByRole("region", { name: "Step 2" });
  await second.getByLabel("What leads here").fill("They pull the elbow free");
  await selectOption(page, second.getByRole("combobox", { name: "Technique" }), "Triangle (Closed guard)");
  await page.getByRole("button", { name: "Add step" }).click();
  const third = page.getByRole("region", { name: "Step 3" });
  await third.getByLabel("What leads here").fill("They posture up");
  await third.getByLabel("Title").fill("Omoplata");
  await page.getByRole("button", { name: "Save system" }).click();

  // The chain, with what leads to each step and the library's notes.
  await expect(page.getByRole("heading", { name: "Closed guard attack chain" })).toBeVisible();
  await expect(page.getByText("From closed guard · 3 techniques · not drilled yet")).toBeVisible();
  const chain = page.getByRole("list", { name: "The chain" });
  await expect(chain.getByText("they pull the elbow free")).toBeVisible();
  await expect(chain.getByText("they posture up")).toBeVisible();
  await expect(chain.getByText("Climb the legs high")).toBeVisible();

  await page.getByRole("button", { name: "Log a drill" }).click();
  const log = page.getByRole("dialog", { name: "Log a drill" });
  await log.getByLabel("Minutes").fill("20");
  await log.getByRole("button", { name: "Save" }).click();
  const covered = page.getByRole("region", { name: "Techniques" });
  await expect(covered.getByRole("link", { name: "Armbar" })).toBeVisible();
  await expect(covered.getByText("Omoplata")).toBeVisible();

  // It counts toward the system, and the technique shows where it's used.
  await covered.getByRole("link", { name: "Armbar" }).click();
  await page.getByRole("region", { name: "In systems" }).getByRole("link", { name: "Closed guard attack chain" }).click();
  await expect(page.getByText(/^From closed guard · 3 techniques · drilled 1×/)).toBeVisible();

  // A class plan takes it as drill blocks, with what leads to each as the note.
  await page.goto("/martial-arts/plans/new");
  await page.getByLabel("Name").fill("Guard class");
  await selectOption(page, page.getByRole("combobox", { name: "Add a system" }), "Closed guard attack chain");
  const blocks = page.getByRole("region", { name: /^Block \d+$/ });
  await expect(blocks).toHaveCount(4);
  await expect(page.getByRole("region", { name: "Block 3" }).getByLabel("Notes for this session")).toHaveValue(
    "If they pull the elbow free",
  );
  await expect(page.getByRole("region", { name: "Block 4" }).getByLabel("Title")).toHaveValue("Omoplata");
});

test("a bag workout times its rounds, calls out techniques, pauses and logs the session", async ({ page }) => {
  // The browser's clock is faked, so the rounds don't have to pass in real time.
  await page.clock.install({ time: new Date("2026-11-03T18:00:00") });
  await page.goto("/martial-arts/techniques?tab=bag");
  await page.getByRole("link", { name: "New bag workout" }).click();
  await page.getByLabel("Name").fill("Two quick rounds");
  await page.getByLabel("Rounds", { exact: true }).fill("2");
  await fillDuration(page, "Each round", "0:20");
  await fillDuration(page, "Rest between", "0:10");
  const callouts = page.getByRole("combobox", { name: "Every round" });
  for (const strike of ["Jab", "Teep"]) {
    await callouts.fill(strike);
    await callouts.press("Enter");
  }
  await chooseSegment(page, "Pace", "Fast");
  await page.getByRole("button", { name: "Save bag workout" }).click();

  await expect(page.getByRole("heading", { name: "Two quick rounds" })).toBeVisible();
  await expect(page.getByText("2 rounds × 0:20, 0:10 rest")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  const timer = page.getByRole("timer", { name: "Two quick rounds" });
  await expect(timer.getByText("Get ready")).toBeVisible();
  await expect(timer.getByText("Next: Jab · Teep")).toBeVisible();

  await page.clock.runFor(15_000);
  await expect(timer.getByText("Round 1 of 2")).toBeVisible();
  await expect(timer.getByTestId("callout")).toHaveText(/^(Jab|Teep)$/);

  // Paused time isn't counted: the round is still on after more than its length.
  await timer.getByRole("button", { name: "Pause" }).click();
  await expect(timer.getByText("Round 1 of 2 · Paused")).toBeVisible();
  await page.clock.runFor(60_000);
  await timer.getByRole("button", { name: "Resume" }).click();
  await expect(timer.getByText("Round 1 of 2", { exact: true })).toBeVisible();

  await page.clock.runFor(16_000);
  await expect(timer.getByText("Rest", { exact: true })).toBeVisible();
  await timer.getByRole("button", { name: "Skip rest" }).click();
  await page.clock.runFor(1_000);
  await expect(timer.getByText("Round 2 of 2")).toBeVisible();
  await timer.getByRole("button", { name: "End workout" }).click();

  await expect(page.getByRole("heading", { name: "Ended early" })).toBeVisible();
  await expect(page.getByLabel("Rounds")).toHaveValue("1");
  await page.getByRole("button", { name: "Log the session" }).click();
  await expect(page.getByRole("heading", { name: "Two quick rounds" })).toBeVisible();
  await expect(page.getByText("1 × 0:20")).toBeVisible();
});
