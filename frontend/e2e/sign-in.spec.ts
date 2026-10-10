import { OWNER } from "./support/api";
import { expect, test } from "./support/fixtures";
import { signOut } from "./support/ui";

// This test creates the account itself, through the setup screen.
test.use({ signedIn: false });

test("first-run setup, signing out, and signing back in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel("Your name").fill(OWNER.displayName);
  await page.getByLabel("Username").fill(OWNER.username);
  await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
  await page.getByLabel("Repeat password").fill(OWNER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Sam" })).toBeVisible();

  await signOut(page);
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Username").fill(OWNER.username);
  await page.getByLabel("Password", { exact: true }).fill("not the right password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Incorrect username or password")).toBeVisible();

  await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Sam" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});
