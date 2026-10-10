/**
 * The `test` every spec uses. Each test gets its own server with an empty database, and its
 * page starts signed in as OWNER unless the spec opts out with `test.use({ signedIn: false })`.
 */
import { test as base } from "@playwright/test";
import { createOwner } from "./api";
import { startServer, type Server } from "./server";

type Options = {
  /** Create the owner account (through the API) and sign the page in before the test. */
  signedIn: boolean;
};

type Fixtures = {
  /** A server for this test alone; `baseURL` points at it. */
  server: Server;
};

export const test = base.extend<Options & Fixtures>({
  signedIn: [true, { option: true }],

  server: async ({}, use, testInfo) => {
    const server = await startServer();
    await use(server);
    await server.stop();
    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach("server output", { body: server.output(), contentType: "text/plain" });
    }
  },

  baseURL: async ({ server }, use) => {
    await use(server.url);
  },

  page: async ({ page, signedIn }, use) => {
    if (signedIn) await createOwner(page.request);
    await use(page);
  },
});

export { expect } from "@playwright/test";
