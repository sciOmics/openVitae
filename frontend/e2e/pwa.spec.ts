import { expect, test } from "./support/fixtures";

// Installing the app doesn't need an account.
test.use({ signedIn: false });

test("the web app manifest is served as one", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toContain("application/manifest+json");
  expect(await response.json()).toMatchObject({
    name: "openVitae",
    display: "standalone",
    start_url: "/",
  });
});

test("the service worker registers", async ({ page, baseURL }) => {
  await page.goto("/");
  const activeWorker = () =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const script = registration?.active?.scriptURL;
      return script ? { script, scope: registration.scope } : null;
    });
  await expect.poll(activeWorker).toEqual({ script: `${baseURL}/sw.js`, scope: `${baseURL}/` });
});
