// The icons a phone crops to its own shape: from icons/logo-full-bleed.svg, which fills the
// square, rather than public/logo.svg with its own rounded corners (they'd show as an inner edge
// under the phone's). Run by `pnpm gen:icons`, after the other icons.
import sharp from "sharp";

const source = new URL("../icons/logo-full-bleed.svg", import.meta.url);
const out = (name) => new URL(`../public/${name}`, import.meta.url).pathname;

for (const [name, size] of [
  ["maskable-icon-512x512.png", 512],
  ["apple-touch-icon-180x180.png", 180],
]) {
  await sharp(source.pathname, { density: 300 }).resize(size, size).png().toFile(out(name));
}
