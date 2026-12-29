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
  /**
   * Sent, but the screens haven't refreshed yet. It still shows (a supplement stays ticked)
   * until they have, so nothing looks undone in between, inviting a second tap.
   */
  sent?: boolean;
};

export type NewEntry = Omit<OutboxEntry, "createdAt" | "refused" | "sent">;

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

/** Whether an entry is still to be sent: neither refused nor already sent. */
export function isWaiting(entry: OutboxEntry): boolean {
  return !entry.refused && !entry.sent;
}

/** What's still to be sent for this person, oldest first. */
export function waiting(userId: string): OutboxEntry[] {
  return entries.filter((entry) => entry.userId === userId && isWaiting(entry));
}

/**
 * Forget an entry: one that hasn't been sent (an undo before sending), or one the server
 * refused. Returns whether that settled it; an entry already sent is forgotten here too, but
 * is on the server, so undoing it still has to go there.
 */
export function discard(id: string): boolean {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return false;
  write(entries.filter((e) => e.id !== id));
  // On its way to the server right now: it may well arrive, so the undo has to follow it.
  return !entry.sent && entry.id !== inFlight;
}

/** Let go of this person's sent entries, once the screens show what the server has. */
export function forgetSent(userId: string): void {
  if (!entries.some((entry) => entry.userId === userId && entry.sent)) return;
  write(entries.filter((entry) => !(entry.userId === userId && entry.sent)));
}

function keep(entry: NewEntry): void {
  write([...entries.filter((e) => e.id !== entry.id), { ...entry, createdAt: new Date().toISOString() }]);
}

/** Whether a 2xx answer came from the server: JSON, or nothing at all. */
function answeredByServer(response: Response): boolean {
  if (response.status === 204) return true;
  return (response.headers.get("content-type") ?? "").includes("application/json");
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
  if (entry.method === "DELETE" && response.status === 404) return { kind: "sent" };
  // Saved means the app's own answer: a captive portal or a proxy's page can answer 200 too.
  if (response.ok) return answeredByServer(response) ? { kind: "sent" } : { kind: "later" };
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
  if (!navigator.onLine || sending !== null || waiting(entry.userId).length > 0) {
    keep(entry);
    return { kept: true };
  }
  const result = await send(entry);
  if (result.kind === "refused") throw result.error;
  if (result.kind === "later") keep(entry);
  return { kept: result.kind === "later" };
}

// The entry being sent at this moment, if any.
let inFlight: string | null = null;

async function sendWaiting(userId: string): Promise<string[][]> {
  const refresh: string[][] = [];
  const tried = new Set<string>();
  // Changes kept while this runs (an undo of the one in flight) are sent in the same run.
  for (;;) {
    const entry = waiting(userId).find((e) => !tried.has(e.id));
    if (!entry) break;
    tried.add(entry.id);
    inFlight = entry.id;
    const result = await send(entry).finally(() => {
      inFlight = null;
    });
    if (result.kind === "later") break;
    if (result.kind === "refused") {
      write(entries.map((e) => (e.id === entry.id ? { ...e, refused: result.error.message } : e)));
    } else {
      write(entries.map((e) => (e.id === entry.id ? { ...e, sent: true } : e)));
      refresh.push(...entry.refresh);
    }
  }
  return refresh;
}

let sending: Promise<string[][]> | null = null;

/**
 * Send what's waiting for this person, oldest first, stopping at the first that has to wait
 * longer; what the server refuses is marked so, and what it takes is marked sent (see
 * ``forgetSent``). Returns the query keys to refresh.
 */
export function flush(userId: string): Promise<string[][]> {
  // One at a time, so nothing is sent twice at once.
  sending ??= sendWaiting(userId).finally(() => {
    sending = null;
  });
  return sending;
}
