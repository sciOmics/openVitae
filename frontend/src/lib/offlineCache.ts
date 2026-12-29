/**
 * A copy of what the app needs to open without a connection, kept on this device: who's signed
 * in, the profile and catalogs, templates and exercises, supplements, recent foods, and what Home
 * and the day views show.
 *
 * It's only shown when the server can't be reached. Otherwise every screen starts from the
 * server's own data, so a form never starts from an older copy (and saves it back over newer
 * changes made on another device).
 */
import type { DehydratedState, Query, QueryClient, QueryKey } from "@tanstack/react-query";
import {
  persistQueryClientRestore,
  persistQueryClientSubscribe,
  type PersistedClient,
  type Persister,
} from "@tanstack/react-query-persist-client";
import { CACHE_KEY } from "./storage";

const DAY_MS = 86_400_000;
const KEEP_FOR_MS = 7 * DAY_MS;
const STORAGE_KEY = CACHE_KEY;
// At most this much of the browser's few megabytes (in characters), leaving room for a workout
// under way and changes waiting to be sent.
const MAX_CHARS = 1_500_000;
// Raise when a kept response changes shape, so an older copy isn't read as the new one. Not
// the build: the copy has to survive an update that's first opened without a connection.
const CACHE_VERSION = "1";
// How long after a change the copy is written: once for a burst of changes.
const WRITE_AFTER_MS = 500;

/** When this app was opened: data from before then came from the kept copy. */
export const STARTED_AT = Date.now();

// Kept whole: the query keys that start with these.
const KEPT_ROOTS = [
  "auth",
  "profile",
  "activity-types",
  "metrics",
  "exercises",
  "templates",
  "supplements",
  "gear",
  "races",
  "plans",
  "schedule",
  "planned-workouts",
];

/** Whether a query is kept on the device: the lists, not the insights and charts. */
export function keptOffline(key: QueryKey): boolean {
  const [root, second] = key;
  if (typeof root !== "string") return false;
  if (KEPT_ROOTS.includes(root)) return true;
  if (root === "activities") return typeof second === "object" && second !== null; // lists
  if (root === "measurements") return second === "summary";
  if (root === "food") return second === "recent" || second === "entries" || second === "nutrition";
  return false;
}

function read(): PersistedClient | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedClient) : undefined;
  } catch {
    return undefined; // storage unavailable or corrupt
  }
}

/** The new copy, with what was kept before and hasn't been fetched since this app was opened,
 * unless it's too old: opening the app without visiting a screen mustn't lose its copy. */
function merge(previous: PersistedClient | undefined, next: PersistedClient): PersistedClient {
  const fresh = new Set(next.clientState.queries.map((query) => query.queryHash));
  const oldest = next.timestamp - KEEP_FOR_MS;
  const before =
    previous?.buster === next.buster
      ? previous.clientState.queries.filter(
          (query) => !fresh.has(query.queryHash) && query.state.dataUpdatedAt > oldest,
        )
      : [];
  return { ...next, clientState: { ...next.clientState, queries: [...next.clientState.queries, ...before] } };
}

function write(client: PersistedClient): void {
  // Newest first, so a full storage drops the oldest; and no more than MAX_CHARS of them.
  const newestFirst = [...client.clientState.queries].sort(
    (a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt,
  );
  let used = 0;
  let queries: DehydratedState["queries"] = newestFirst.filter((query) => {
    used += JSON.stringify(query).length;
    return used <= MAX_CHARS;
  });
  for (;;) {
    try {
      const clientState = { ...client.clientState, queries };
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...client, clientState }));
      return;
    } catch {
      if (queries.length === 0) return; // storage unavailable
      queries = queries.slice(0, -1);
    }
  }
}

let pending: PersistedClient | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

const persister: Persister = {
  persistClient: (client) => {
    pending = client;
    timer ??= setTimeout(() => {
      timer = undefined;
      if (pending) write(merge(read(), pending));
      pending = null;
    }, WRITE_AFTER_MS);
  },
  restoreClient: () => read(),
  removeClient: () => {
    pending = null;
    clearTimeout(timer);
    timer = undefined;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // nothing kept
    }
  },
};

/** Keep the copy up to date from now on, as what it holds changes. */
export function keepOnDevice(client: QueryClient): void {
  // In memory as long as on the device, so they're there to keep.
  for (const root of [...KEPT_ROOTS, "activities", "measurements", "food"]) {
    client.setQueryDefaults([root], { gcTime: KEEP_FOR_MS });
  }
  persistQueryClientSubscribe({
    queryClient: client,
    persister,
    buster: CACHE_VERSION,
    dehydrateOptions: {
      shouldDehydrateQuery: (query: Query) =>
        query.state.status === "success" && keptOffline(query.queryKey),
      shouldDehydrateMutation: () => false,
    },
  });
}

let restoring: Promise<void> | null = null;

/** Show the kept copy: for when the server can't be reached. Once per opening of the app. */
export function restoreKeptCopy(client: QueryClient): Promise<void> {
  restoring ??= persistQueryClientRestore({
    queryClient: client,
    persister,
    maxAge: KEEP_FOR_MS,
    buster: CACHE_VERSION,
  });
  return restoring;
}

/** Forget the kept copy: when signing in or out, so one account's copy is never another's. */
export function forgetKeptCopy(): void {
  persister.removeClient();
}
