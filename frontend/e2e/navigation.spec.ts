import { expect, test } from "./support/fixtures";

// A wide but short window: the sidebar has to scroll to show every screen.
test.use({ viewport: { width: 1280, height: 600 }, isMobile: false, hasTouch: false });

test("on a wide screen, the sidebar reaches every screen and marks the one open", async ({
  page,
}) => {
  await page.goto("/");
  const sidebar = page.getByRole("navigation");

  // Screens listed under More on phones are in the sidebar too.
  for (const screen of ["Coach", "Charts", "Martial arts", "Food", "Exercise library"]) {
    await expect(sidebar.getByRole("link", { name: screen, exact: true })).toHaveCount(1);
  }

  await sidebar.getByRole("link", { name: "Food", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Food", exact: true })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Food", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // The exercise library is under Workouts' address, but only its own entry is marked.
  await sidebar.getByRole("link", { name: "Exercise library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Exercises", exact: true })).toBeVisible();
  await expect(sidebar.locator('[aria-current="page"]')).toHaveText("Exercise library");
});
