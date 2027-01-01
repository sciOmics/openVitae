import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { openMore, openSettings } from "./support/ui";

const ALEX = { name: "Alex Doe", username: "alex", password: "a long passphrase for alex" };

/** Another browser, as someone else would have. */
async function elsewhere(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
  return context.newPage();
}

/** Make a link in the People settings and read it off the dialog. */
async function linkFrom(page: Page, menuItem?: string): Promise<string> {
  if (menuItem) {
    await page.getByRole("button", { name: `Change ${ALEX.name}'s account` }).click();
    await page.getByRole("menuitem", { name: menuItem }).click();
    await page.getByRole("button", { name: "Make reset link" }).click();
  } else {
    await page.getByRole("button", { name: "Invite someone" }).click();
    await page.getByLabel("Who it's for").fill("Alex");
    await page.getByRole("button", { name: "Make invite link" }).click();
  }
  const link = (await page.getByRole("dialog").getByText(/\/(join|reset-password)#/).textContent()) ?? "";
  await page.getByRole("button", { name: "Done" }).click();
  return link;
}

test("inviting someone, who makes an account of their own, and helping them back in", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/");
  await openSettings(page, "People");
  const invite = await linkFrom(page);
  expect(invite).toMatch(/\/join#.{20,}$/);
  await expect(page.getByRole("group", { name: "Invite for Alex" })).toBeVisible();

  // Alex opens the link on their own phone.
  const alex = await elsewhere(browser, baseURL);
  await alex.goto(invite);
  await expect(alex.getByText("Sam Tester invited you. Make your account.")).toBeVisible();
  await alex.getByLabel("Your name").fill(ALEX.name);
  await alex.getByLabel("Username").fill(ALEX.username);
  await alex.getByLabel("Password", { exact: true }).fill(ALEX.password);
  await alex.getByLabel("Repeat password").fill(ALEX.password);
  await alex.getByRole("checkbox", { name: /I agree to its disclaimer/ }).check();
  await alex.getByRole("button", { name: "Create account" }).click();
  await expect(alex.getByText("Step 1 of 5: How you measure")).toBeVisible();

  // The invite is used up, and Alex is on the owner's list.
  await page.reload();
  await expect(page.getByRole("group", { name: "Invite for Alex" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: ALEX.name })).toContainText("alex");
  const again = await elsewhere(browser, baseURL);
  await again.goto(invite);
  await expect(again.getByText(/expired or has been used/)).toBeVisible();

  // Only the owner has the People section.
  await alex.goto("/settings");
  await expect(alex.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(alex.getByRole("link", { name: /^People/ })).toHaveCount(0);

  // Alex forgot their password: the owner makes a reset link.
  const reset = await linkFrom(page, "Password reset link");
  expect(reset).toMatch(/\/reset-password#.{20,}$/);
  const phone = await elsewhere(browser, baseURL);
  await phone.goto(reset);
  await expect(phone.getByText("Choose a new password for alex.")).toBeVisible();
  const fresh = "another passphrase for alex";
  await phone.getByLabel("New password").fill(fresh);
  await phone.getByLabel("Repeat password").fill(fresh);
  await phone.getByRole("button", { name: "Set password" }).click();
  await phone.getByRole("link", { name: "Sign in" }).click();
  await phone.getByLabel("Username").fill(ALEX.username);
  await phone.getByLabel("Password", { exact: true }).fill(fresh);
  await phone.getByRole("button", { name: "Sign in" }).click();
  await expect(phone.getByText("Step 1 of 5: How you measure")).toBeVisible();

  // Turned off, Alex can't sign in.
  await page.getByRole("button", { name: `Change ${ALEX.name}'s account` }).click();
  await page.getByRole("menuitem", { name: "Turn account off" }).click();
  await expect(page.getByRole("group", { name: ALEX.name })).toContainText("Turned off");
  const later = await elsewhere(browser, baseURL);
  await later.goto("/login");
  await later.getByLabel("Username").fill(ALEX.username);
  await later.getByLabel("Password", { exact: true }).fill(fresh);
  await later.getByRole("button", { name: "Sign in" }).click();
  await expect(later.getByText(/This account is turned off/)).toBeVisible();

  // Deleting takes the owner's password.
  await page.getByRole("button", { name: `Change ${ALEX.name}'s account` }).click();
  await page.getByRole("menuitem", { name: "Delete account…" }).click();
  await page.getByLabel("Your password").fill("correct horse battery staple");
  await page.getByRole("button", { name: `Delete ${ALEX.name}'s account` }).click();
  await expect(page.getByRole("group", { name: ALEX.name })).toHaveCount(0);
});

test("a link opened while signed in asks to sign out first", async ({ page }) => {
  await page.goto("/join#some-token");
  await expect(page.getByText("You're signed in as sam.")).toBeVisible();
  await page.getByRole("link", { name: "Back to the app" }).click();
  await openMore(page, "Settings");
});
