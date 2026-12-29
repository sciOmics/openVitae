import { defineConfig, minimal2023Preset } from "@vite-pwa/assets-generator/config";

// Regenerate the PNG icons in public/ after changing logo.svg: `pnpm gen:icons`. The icons that
// iOS and Android crop to their own shapes (apple-touch-icon, maskable) come from
// icons/logo-full-bleed.svg instead, in scripts/full-bleed-icons.mjs.
export default defineConfig({
  preset: { ...minimal2023Preset, apple: { sizes: [] }, maskable: { sizes: [] } },
  images: ["public/logo.svg"],
});
