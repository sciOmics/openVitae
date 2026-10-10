import { defineConfig, minimal2023Preset } from "@vite-pwa/assets-generator/config";

// iOS and Android crop home-screen icons to their own shapes, so those variants fill the square
// (no padding, corners filled with the logo's mid-tone) instead of floating on white.
const fullBleed = { padding: 0, resizeOptions: { background: "#14a479", fit: "contain" as const } };

// Regenerate the PNG icons in public/ after changing logo.svg: `pnpm gen:icons`.
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    apple: { ...minimal2023Preset.apple, ...fullBleed },
    maskable: { ...minimal2023Preset.maskable, ...fullBleed },
  },
  images: ["public/logo.svg"],
});
