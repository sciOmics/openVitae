import { expect, test } from "./support/fixtures";
import { expectToast, openMore } from "./support/ui";

// Nothing leaves the machine: the topic is a closed port on this computer.
const TOPIC = "http://127.0.0.1:9/training-topic";

test("notifications: saving a topic, keeping the token secret, and a test that fails", async ({
  page,
}) => {
  await page.goto("/");
  await openMore(page, "Settings");
  const card = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await card.getByLabel("ntfy topic").fill(TOPIC);
  await card.getByLabel("Access token").fill("tk_made_up");
  await card.getByRole("button", { name: "Save notifications" }).click();
  await expectToast(page, "Notifications saved");
  await expect(card.getByText("Saved (encrypted). Type a new one to replace it.")).toBeVisible();
  await expect(card.getByLabel("Access token")).toHaveValue("");

  await card.getByRole("button", { name: "Send a test" }).click();
  await expect(card.getByText(/^Not sent:/)).toBeVisible();

  await card.getByRole("button", { name: "Stop" }).click();
  await expect(card.getByRole("button", { name: "Send a test" })).toHaveCount(0);
});

test("notifications: a weigh-in reminder and load alerts, kept after a reload", async ({ page }) => {
  await page.goto("/");
  await openMore(page, "Settings");
  const card = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await card.getByLabel("ntfy topic").fill(TOPIC);
  // From the keyboard: at phone size the fixed header and tab bar can cover a switch.
  await card.getByRole("switch", { name: "Weigh-in reminder" }).focus();
  await page.keyboard.press("Space");
  await card.getByLabel("After how many days").fill("10");
  await card.getByRole("switch", { name: "Training load jumps" }).focus();
  await page.keyboard.press("Space");
  await card.getByRole("button", { name: "Save notifications" }).click();
  await expectToast(page, "Notifications saved");

  await page.reload();
  const saved = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await expect(saved.getByRole("switch", { name: "Weigh-in reminder" })).toBeChecked();
  await expect(saved.getByLabel("After how many days")).toHaveValue("10");
  await expect(saved.getByRole("switch", { name: "Training load jumps" })).toBeChecked();
});

test("notifications: another service through Apprise, its address kept secret", async ({ page }) => {
  await page.goto("/");
  await openMore(page, "Settings");
  const card = page.locator(".mantine-Card-root", { hasText: "Weekly summary" });
  await card.getByText("Another service", { exact: true }).click();
  // A webhook on a closed port of this computer: nothing leaves the machine.
  await card.getByLabel("Apprise address").fill("json://127.0.0.1:9/made-up-hook");
  await card.getByRole("button", { name: "Save notifications" }).click();
  await expectToast(page, "Notifications saved");
  await expect(card.getByText(/Saved \(encrypted\): sends to JSON/)).toBeVisible();
  await expect(card.getByLabel("Apprise address")).toHaveValue("");

  await card.getByRole("button", { name: "Send a test" }).click();
  await expect(card.getByText(/^Not sent:/)).toBeVisible();
  await expect(card.getByText(/made-up-hook/)).toHaveCount(0);
});
