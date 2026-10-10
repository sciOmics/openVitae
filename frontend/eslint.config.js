import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

// End-to-end tests run in Node and drive the app through a browser.
const E2E_FILES = ["e2e/**/*.ts", "playwright.config.ts"];

export default defineConfig([
  globalIgnores(["dist", "dev-dist", "src/api/schema.d.ts", "playwright-report", "test-results"]),
  {
    files: ["**/*.{ts,tsx}"],
    ignores: E2E_FILES,
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
  },
  {
    files: E2E_FILES,
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.node },
    rules: {
      // Playwright fixtures that need no other fixture start with `async ({}, use) =>`.
      "no-empty-pattern": ["error", { allowObjectPatternsAsParameters: true }],
    },
  },
]);
