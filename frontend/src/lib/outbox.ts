/**
 * Changes made without a connection: kept on this device, in order, and sent once the server can
 * be reached again, even if the app was closed in between. Each record carries an id made here,
 * so sending one twice (when an answer is lost on its way back) can't create it twice.
 */
import { ApiError, describeError } from "../api/client";

export type OutboxEntry = {
  /** Unique in the outbox: the new record's own id, or the record's for an undo. */
  id: string;
  /** Whose change it is: it's only sent while they're signed in. */
  userId: string;
  method: "POST" | "DELETE";
  path: string;
  body?: unknown;
  kind: "measurements" | "intake" | "intake-undo" | "food-entry";
  /** What it is, in the list of waiting changes: "Weigh-in: 81.3 kg". */
  label: string;
  /** The day it belongs to, so a day's view can show it while it waits. */
  date: string;
  /** For an intake, its supplement; for an undo, the intake. */
  ref?: string;
  /** Query keys to refresh once it's sent. */
  refresh: string[][];
  createdAt: string;
  /** Why the server refused it. It's kept, to show, until it's discarded. */
  refused?: string;
};

export type NewEntry = Omit<OutboxEntry, "createdAt" | "refused">;

const STORAGE_KEY = "openvitae.outbox";
const TIMEOUT_MS = 15_000;

const listeners = new Set<() => void>();
let entries: OutboxEntry[] = read();

function read(): OutboxEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
  } catch {
    return []; // storage unavailable or corrupt
  }
}

function write(next: OutboxEntry[]): void {
  entries = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private browsing or full storage: kept for as long as the app is open.
  }
  listeners.forEach((listener) => listener());
}

if (typeof window !== "undefined") {
  // Another tab of the app changed it.
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    entries = read();
    listeners.forEach((listener) => listener());
  });
}

/** "1 change", "3 changes". */
export function changes(count: number): string {
  return `${count} ${count === 1 ? "change" : "changes"}`;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Everything in the outbox; the same array until it changes. */
export function snapshot(): OutboxEntry[] {
  return entries;
}

/** What's still to be sent for this person, oldest first. */
export function waiting(userId: string): OutboxEntry[] {
  return entries.filter((entry) => entry.userId === userId && !entry.refused);
}

/** Forget an entry: one that hasn't been sent (an undo before sending), or one the server
 * refused. Returns whether it was there. */
export function discard(id: string): boolean {
  if (!entries.some((entry) => entry.id === id)) return false;
  write(entries.filter((entry) => entry.id !== id));
  return true;
}

function keep(entry: NewEntry): void {
  write([...entries.filter((e) => e.id !== entry.id), { ...entry, createdAt: new Date().toISOString() }]);
}

type Result = { kind: "sent" } | { kind: "later" } | { kind: "refused"; error: ApiError };

async function send(entry: NewEntry): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(entry.path, {
      method: entry.method,
      headers: { "Content-Type": "application/json", "X-Requested-With": "openvitae" },
      body: entry.body === undefined ? undefined : JSON.stringify(entry.body),
      credentials: "same-origin",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { kind: "later" }; // no connection, or no answer in time
  }
  // An undo of something already gone has nothing left to do.
  if (response.ok || (entry.method === "DELETE" && response.status === 404)) return { kind: "sent" };
  // Signed out, busy or briefly unavailable: try again later.
  if ([401, 408, 429].includes(response.status) || response.status >= 500) return { kind: "later" };
  const detail: unknown = await response.json().catch(() => undefined);
  return { kind: "refused", error: new ApiError(response.status, describeError(detail, response)) };
}

/**
 * Send a change now, or keep it to send later: without a connection, or while earlier changes
 * are still waiting (they go first). Throws when the server refuses it, as a normal save would.
 */
export async function sendOrKeep(entry: NewEntry): Promise<{ kept: boolean }> {
  if (!navigator.onLine || waiting(entry.userId).length > 0) {
    keep(entry);
    return { kept: true };
  }
  const result = await send(entry);
  if (result.kind === "refused") throw result.error;
  if (result.kind === "later") keep(entry);
  return { kept: result.kind === "later" };
}

async function sendWaiting(userId: string): Promise<string[][]> {
  const refresh: string[][] = [];
  for (const entry of waiting(userId)) {
    const result = await send(entry);
    if (result.kind === "later") break;
    if (result.kind === "refused") {
      write(entries.map((e) => (e.id === entry.id ? { ...e, refused: result.error.message } : e)));
    } else {
      write(entries.filter((e) => e.id !== entry.id));
      refresh.push(...entry.refresh);
    }
  }
  return refresh;
}

let sending: Promise<string[][]> | null = null;

/**
 * Send what's waiting for this person, oldest first, stopping at the first that has to wait
 * longer; what the server refuses is marked so. Returns the query keys to refresh.
 */
export function flush(userId: string): Promise<string[][]> {
  // One at a time, so nothing is sent twice at once.
  sending ??= sendWaiting(userId).finally(() => {
    sending = null;
  });
  return sending;
}
