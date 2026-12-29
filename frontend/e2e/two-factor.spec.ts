import type { Locator, Page } from "@playwright/test";
import { OWNER } from "./support/api";
import { expect, test } from "./support/fixtures";
import { currentStep, totp, wrongCode } from "./support/totp";
import { openSettings, signOut } from "./support/ui";

/** Types a code into the six boxes, the way a person would; the last digit submits it. */
async function enterCode(boxes: Locator, code: string): Promise<void> {
  await expect(boxes).toHaveCount(6);
  await boxes.first().pressSequentially(code);
}

/** The six code boxes; their one-time-code hint lets phones offer codes from the app. */
function codeBoxes(scope: Page | Locator): Locator {
  return scope.locator('input[autocomplete="one-time-code"]');
}

async function signInWithPassword(page: Page): Promise<void> {
  await page.getByLabel("Username").fill(OWNER.username);
  await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Enter the 6-digit code from your authenticator app.")).toBeVisible();
}

test("turning on two-factor sign-in, then signing in with a recovery code and an app code", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Protect your health data")).toBeVisible();
  await openSettings(page, "Sign-in and security");
  const card = page.locator(".mantine-Card-root").filter({ has: page.getByText("Two-factor sign-in", { exact: true }) });
  await expect(card.getByText("Off", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Set up" }).click();

  const dialog = page.getByRole("dialog", { name: "Set up two-factor sign-in" });
  await dialog.getByLabel("Password", { exact: true }).fill(OWNER.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(
    dialog.getByRole("img", { name: "QR code for your authenticator app" }),
  ).toHaveAttribute("src", /^data:image\/svg\+xml/);
  // The key for typing into an app by hand, shown in groups of four.
  const secret = (await dialog.locator("code").innerText()).replace(/\s/g, "");
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);

  // A wrong code is refused, and the boxes empty for another try.
  await enterCode(codeBoxes(dialog), wrongCode(secret));
  await expect(dialog.getByText(/That code didn't match/)).toBeVisible();
  for (const box of await codeBoxes(dialog).all()) await expect(box).toHaveValue("");

  // The server remembers the step of the code that turned it on, and won't take it again.
  const enabledStep = currentStep();
  await enterCode(codeBoxes(dialog), totp(secret, enabledStep));
  await expect(dialog.getByText("Two-factor sign-in is on.")).toBeVisible();
  const codes = dialog.locator("code");
  await expect(codes).toHaveCount(10);
  const recoveryCodes = await codes.allInnerTexts();
  for (const code of recoveryCodes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
  await dialog.getByRole("button", { name: "I've saved my recovery codes" }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByText("On", { exact: true })).toBeVisible();
  await expect(card).toContainText("10 recovery codes left");

  // Without the phone: a recovery code instead of the app's code.
  await signOut(page);
  await signInWithPassword(page);
  await page.getByRole("button", { name: "Use a recovery code instead" }).click();
  await page.getByLabel("Recovery code").fill(recoveryCodes[0]);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Sam" })).toBeVisible();
  await expect(page.getByText("Protect your health data")).toHaveCount(0);
  await openSettings(page, "Sign-in and security");
  await expect(card).toContainText("9 recovery codes left");

  // With the app: the next step's code, since the one used to turn it on can't be replayed.
  await signOut(page);
  await signInWithPassword(page);
  await enterCode(codeBoxes(page), totp(secret, Math.max(enabledStep + 1, currentStep())));
  await expect(page.getByRole("heading", { name: "Hello, Sam" })).toBeVisible();
});
