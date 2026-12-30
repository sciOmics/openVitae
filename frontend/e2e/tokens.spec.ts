import { expect, test } from "./support/fixtures";
import { expectNoModal, openSettings } from "./support/ui";
import { OWNER } from "./support/api";

test("making a read-only access token, using it from a script, and revoking it", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await openSettings(page, "Sign-in and security");
  const card = page.locator(".mantine-Card-root", { hasText: "Access tokens" });
  await card.getByRole("button", { name: "New token" }).click();
  const form = page.getByRole("dialog", { name: "New access token" });
  await form.getByLabel("What it's for").fill("Weigh-in shortcut");
  await form.getByLabel("Your password").fill(OWNER.password);
  await form.getByRole("button", { name: "Make token" }).click();

  const shown = page.getByRole("dialog", { name: "Your new token" });
  await expect(shown.getByText("Copy it now")).toBeVisible();
  const token = (await shown.locator("pre").first().textContent())!.trim();
  expect(token).toMatch(/^ovt_/);
  await shown.getByRole("button", { name: "Done" }).click();
  await expectNoModal(page);
  await expect(card.getByText("Weigh-in shortcut")).toBeVisible();
  await expect(card.getByText("Read only", { exact: true })).toBeVisible();

  // A script: no cookie, just the token.
  const auth = { Authorization: `Bearer ${token}` };
  expect((await request.get("/api/v1/activities", { headers: auth })).status()).toBe(200);
  const write = await request.post("/api/v1/activities", {
    headers: auth,
    data: { type: "run", date: "2026-10-01", extra: {} },
  });
  expect(write.status()).toBe(403);
  await page.reload();
  await expect(card.getByText(/^Last used /)).toBeVisible();

  await card.getByRole("button", { name: "Revoke" }).click();
  await card.getByRole("button", { name: "Revoke" }).click(); // confirm
  await expect(card.getByText("No tokens.")).toBeVisible();
  expect((await request.get("/api/v1/activities", { headers: auth })).status()).toBe(401);
});

test("an assistant token, for MCP, with the kinds of data it may look at", async ({ page }) => {
  await page.goto("/");
  await openSettings(page, "Sign-in and security");
  const card = page.locator(".mantine-Card-root", { hasText: "Access tokens" });
  await card.getByRole("button", { name: "New token" }).click();
  const form = page.getByRole("dialog", { name: "New access token" });
  await form.getByLabel("What it's for").fill("Claude Code");
  await form.getByText("Assistant", { exact: true }).click();
  await expect(form.getByText(/^For an assistant such as Claude Code, over MCP/)).toBeVisible();
  // As the coach: the journal, symptoms and food aren't ticked at first.
  await expect(form.getByRole("checkbox", { name: "Journal and symptoms" })).not.toBeChecked();
  await expect(form.getByRole("checkbox", { name: "Training" })).toBeChecked();
  await form.getByRole("checkbox", { name: "Food" }).check();
  await form.getByLabel("Your password").fill(OWNER.password);
  await form.getByRole("button", { name: "Make token" }).click();

  const shown = page.getByRole("dialog", { name: "Your new token" });
  await expect(shown.getByText(/^claude mcp add --transport http openvitae .*\/mcp/)).toBeVisible();
  await shown.getByRole("button", { name: "Done" }).click();
  await expectNoModal(page);
  await expect(card.getByText("Assistant", { exact: true })).toBeVisible();
  await expect(card.getByText(/^May look at: Profile, Training, .*Food$/)).toBeVisible();
});

test("a new password revokes the access tokens too, unless the box is cleared", async ({ page, request }) => {
  const made = await page.request.post("/api/v1/tokens", {
    headers: { "X-Requested-With": "openvitae-e2e" },
    data: { name: "Old shortcut", password: OWNER.password },
  });
  expect(made.status()).toBe(201);
  const auth = { Authorization: `Bearer ${(await made.json()).token}` };

  await page.goto("/");
  await openSettings(page, "Sign-in and security");
  const tokens = page.locator(".mantine-Card-root", { hasText: "Access tokens" });
  await expect(tokens.getByText("Old shortcut")).toBeVisible();
  const password = page.locator(".mantine-Card-root", { hasText: "Repeat new password" });
  await password.getByLabel("Current password").fill(OWNER.password);
  await password.getByLabel("New password", { exact: true }).fill("a brand new password");
  await password.getByLabel("Repeat new password").fill("a brand new password");
  await expect(password.getByRole("checkbox", { name: "Also revoke access tokens" })).toBeChecked();
  await password.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText(/access tokens revoked/)).toBeVisible();
  await expect(tokens.getByText("No tokens.")).toBeVisible();
  expect((await request.get("/api/v1/activities", { headers: auth })).status()).toBe(401);
});
