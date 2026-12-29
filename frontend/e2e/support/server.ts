/**
 * Runs the real backend for one test: an empty data directory and a free port, serving the
 * built web app from frontend/dist. First-run setup only works once per database, and a fresh
 * database also keeps tests independent of each other and of the order they run in.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { SETUP_CODE } from "./api";

const FRONTEND_DIR = path.resolve(import.meta.dirname, "../..");
const BACKEND_DIR = path.resolve(FRONTEND_DIR, "../backend");

// Generous: the first start after `uv sync` also compiles the Python files.
const START_TIMEOUT_MS = 30_000;
const STOP_TIMEOUT_MS = 5_000;

export type Server = {
  /** Where the app is served, e.g. "http://127.0.0.1:41873". */
  url: string;
  /** Everything the server has printed, to attach to a failed test. */
  output: () => string;
  /** Stops the server and deletes its data. */
  stop: () => Promise<void>;
};

// Process groups of running servers, killed if this worker exits without stopping them.
const running = new Set<number>();
process.on("exit", () => running.forEach((pid) => signalGroup(pid, "SIGKILL")));

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // Already gone.
  }
}

export async function startServer(): Promise<Server> {
  const dataDir = await mkdtemp(path.join(tmpdir(), "openvitae-e2e-"));
  const child = spawn("uv", ["run", "--locked", "openvitae", "serve"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      OPENVITAE_DATA_DIR: dataDir,
      OPENVITAE_STATIC_DIR: path.join(FRONTEND_DIR, "dist"),
      OPENVITAE_HOST: "127.0.0.1",
      // Port 0 lets the system pick a free port; the startup message says which one.
      OPENVITAE_PORT: "0",
      OPENVITAE_LOG_LEVEL: "info",
      OPENVITAE_SCHEDULER_ENABLED: "false",
      OPENVITAE_SETUP_CODE: SETUP_CODE,
      // Food lookups go to a closed port here: tests never reach Open Food Facts or USDA.
      OPENVITAE_FOOD_LOOKUP_URL: "http://127.0.0.1:9",
      OPENVITAE_USDA_URL: "http://127.0.0.1:9",
      // The tests use plain HTTP, where browsers (WebKit in particular) drop Secure cookies.
      OPENVITAE_COOKIE_SECURE: "false",
      PYTHONUNBUFFERED: "1",
    },
    // A process group of its own, so stopping it also stops the Python process uv starts.
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const pid = child.pid;
  if (pid !== undefined) running.add(pid);

  let output = "";
  const started = new Promise<string>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      const match = /Uvicorn running on (http:\/\/\S+)/.exec(output);
      if (match) resolve(match[1]);
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("error", (error) =>
      reject(new Error(`Couldn't run the server with uv (is it installed?): ${error.message}`)),
    );
    child.once("exit", (code, signal) =>
      reject(new Error(`The server stopped (${signal ?? code}) while starting:\n${output}`)),
    );
  });

  let stopping: Promise<void> | undefined;
  const stop = () =>
    (stopping ??= (async () => {
      if (pid !== undefined && child.exitCode === null && child.signalCode === null) {
        const exited = new Promise((resolve) => child.once("exit", resolve));
        signalGroup(pid, "SIGTERM");
        const kill = setTimeout(() => signalGroup(pid, "SIGKILL"), STOP_TIMEOUT_MS);
        await exited;
        clearTimeout(kill);
      }
      if (pid !== undefined) running.delete(pid);
      await rm(dataDir, { recursive: true, force: true });
    })());

  try {
    const deadline = Date.now() + START_TIMEOUT_MS;
    const url = await beforeDeadline(
      started,
      deadline,
      () => `The server didn't start:\n${output}`,
    );
    await waitForEmptyDatabase(url, deadline);
    return { url, output: () => output, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

function beforeDeadline<T>(
  promise: Promise<T>,
  deadline: number,
  message: () => string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message())), deadline - Date.now());
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Waits until the server answers and asks for first-run setup, i.e. its database is new. */
async function waitForEmptyDatabase(url: string, deadline: number): Promise<void> {
  let last = "no answer";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/api/v1/auth/status`);
      const body = await response.text();
      if (response.ok && (JSON.parse(body) as { setup_required?: boolean }).setup_required) return;
      last = `${response.status} ${body}`;
    } catch (error) {
      last = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The server at ${url} isn't ready with an empty database (${last})`);
}
