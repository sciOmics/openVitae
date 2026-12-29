/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Register the service worker from a separate file; the server's CSP forbids inline scripts.
      injectRegister: "script",
      includeAssets: ["favicon.ico", "logo.svg", "apple-touch-icon-180x180.png", "color-scheme.js"],
      manifest: {
        name: "openVitae",
        short_name: "openVitae",
        description: "Self-hosted health and fitness tracker",
        theme_color: "#ffffff",
        background_color: "#ffffff",
        display: "standalone",
        start_url: "/",
        scope: "/",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          {
            src: "maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Shows the app's own notifications (public/push.js).
        importScripts: ["push.js"],
        // The barcode reader's WebAssembly (1 MB) is fetched when it's first needed instead, and
        // kept from then on, so scanning works offline too.
        globIgnores: ["**/zxing_reader*.wasm"],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/assets/") && url.pathname.endsWith(".wasm"),
            handler: "CacheFirst",
            options: { cacheName: "barcode-reader", expiration: { maxEntries: 2 } },
          },
        ],
        // A new version takes over at once, so Reload (or the next start) gets it, rather than
        // waiting until every window of the app has closed.
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: "/index.html",
        // Never answer API requests (or the API docs) from the offline cache.
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  server: {
    // `pnpm dev` serves the app on :5173 and forwards API calls to the backend.
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  test: {
    // Unit tests sit next to the code; the Playwright tests in e2e/ run with `pnpm e2e`.
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
