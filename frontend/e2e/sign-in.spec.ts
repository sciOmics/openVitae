import { listMeasurements, OWNER, SETUP_CODE } from "./support/api";
import { expect, test } from "./support/fixtures";
import { chooseSegment, signOut } from "./support/ui";

// This test creates the account itself, through the setup screen.
test.use({ signedIn: false });

test("first-run setup, the welcome steps, signing out, and signing back in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel("Setup code").fill(SETUP_CODE);
  await page.getByLabel("Your name").fill(OWNER.displayName);
  await page.getByLabel("Username").fill(OWNER.username);
  await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
  await page.getByLabel("Repeat password").fill(OWNER.password);
  // The disclaimer and terms are agreed to first; they can be read from the link.
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Agree to the terms to go on")).toBeVisible();
  await page.getByRole("button", { name: "disclaimer and terms of use" }).click();
  const terms = page.getByRole("dialog", { name: "Disclaimer and terms of use" });
  await expect(terms).toContainText("not a medical device");
  await terms.getByRole("button", { name: "Close" }).click();
  await page.getByRole("checkbox", { name: /I agree to its disclaimer/ }).check();
  await page.getByRole("button", { name: "Create account" }).click();

  // Units, what's tracked, a few facts, a goal, then where data comes from.
  await expect(page.getByText("Step 1 of 5: How you measure")).toBeVisible();
  await chooseSegment(page, "Distance", "Miles");
  await chooseSegment(page, "Body weight", "lb");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Step 2 of 5: What you track")).toBeVisible();
  // A new account starts small.
  for (const name of ["Running insights", "Food", "Goals"]) {
    await expect(page.getByRole("checkbox", { name })).toBeChecked();
  }
  await expect(page.getByRole("checkbox", { name: "Plan" })).not.toBeChecked();
  await page.locator("label", { hasText: /^Food$/ }).click();
  await expect(page.getByRole("checkbox", { name: "Food" })).not.toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Step 3 of 5: About you")).toBeVisible();
  await page.getByLabel("Height (cm)").fill("178");
  await page.getByLabel("Weight today (lb)").fill("181.4");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Step 4 of 5: A goal")).toBeVisible();
  await page.getByLabel("Body weight (lb)").fill("172");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("button", { name: "Import files" })).toBeVisible();
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Sam" })).toBeVisible();
  const profile = await (await page.request.get("/api/v1/profile")).json();
  expect([profile.distance_unit, profile.weight_unit, profile.height_m, profile.onboarded]).toEqual([
    "mi",
    "lb",
    1.78,
    true,
  ]);
  expect(profile.hidden_features).toEqual(
    ["coach", "food", "fuel", "garmin", "gear", "journal", "martial_arts", "plan", "races", "supplements"],
  );
  expect(profile.hidden_metrics).toEqual(["body_fat", "waist"]);
  const [weight] = await listMeasurements(page.request, "body_weight");
  expect(weight.value).toBeCloseTo(82.28, 2);
  const goals = await (await page.request.get("/api/v1/goals")).json();
  expect(goals.map((g: { title: string }) => g.title)).toEqual(["Body weight down to 172 lb"]);
  // Done with: home stays home.
  await page.reload();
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
