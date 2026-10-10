/**
 * Gets both halves of the app ready before any test starts a server. The tests use the built
 * web app in frontend/dist, as the server ships it, so it's rebuilt when it's missing or older
 * than its sources and a run never tests stale code.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const FRONTEND_DIR = path.resolve(import.meta.dirname, "../..");
const BACKEND_DIR = path.resolve(FRONTEND_DIR, "../backend");
// What `pnpm build` reads; dist/ is out of date when any of these changed after it was built.
const SOURCES = ["src", "public", "index.html", "vite.config.ts", "package.json", "pnpm-lock.yaml"];

function lastChanged(source: string): number {
  const full = path.join(FRONTEND_DIR, source);
  if (!statSync(full).isDirectory()) return statSync(full).mtimeMs;
  const files = readdirSync(full, { recursive: true, encoding: "utf8" });
  return Math.max(0, ...files.map((file) => statSync(path.join(full, file)).mtimeMs));
}

export default function globalSetup(): void {
  const built = path.join(FRONTEND_DIR, "dist", "index.html");
  if (!existsSync(built) || statSync(built).mtimeMs < Math.max(...SOURCES.map(lastChanged))) {
    console.log("frontend/dist is missing or older than the source: running pnpm build");
    execFileSync("pnpm", ["build"], { cwd: FRONTEND_DIR, stdio: "inherit" });
  }
  // Install the server's packages once, rather than in every test's `uv run` at the same time.
  // --inexact leaves alone anything else installed in the environment.
  execFileSync("uv", ["sync", "--locked", "--inexact", "--quiet"], {
    cwd: BACKEND_DIR,
    stdio: "inherit",
  });
}
