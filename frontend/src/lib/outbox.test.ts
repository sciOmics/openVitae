import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewEntry } from "./outbox";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
}

let online = true;
// The server's answers, in order: a status, "down" for no answer at all, or "portal" for a
// page from something in between (a captive portal) answering 200.
let answers: (number | "down" | "portal")[] = [];
// While set, the next request waits for it to be called before answering.
let hold: Promise<void> | null = null;
let sent: string[] = [];

/** The outbox as a newly opened app sees it. */
async function openApp() {
  vi.resetModules();
  return import("./outbox");
}

const entry = (id: string, more: Partial<NewEntry> = {}): NewEntry => ({
  id,
  userId: "u1",
  method: "POST",
  path: "/api/v1/measurements",
  body: [{ id }],
  kind: "measurements",
  label: `Reading ${id}`,
  date: "2026-10-10",
  refresh: [["measurements"]],
  ...more,
});

beforeEach(() => {
  online = true;
  answers = [];
  sent = [];
  hold = null;
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("navigator", {
    get onLine() {
      return online;
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit) => {
      const answer = answers.shift() ?? 201;
      if (answer === "down") throw new TypeError("Failed to fetch");
      sent.push(`${init.method} ${path}`);
      if (hold) {
        const waitFor = hold;
        hold = null;
        await waitFor;
      }
      if (answer === "portal") return new Response("<html>Sign in to the Wi-Fi</html>", { status: 200, headers: { "Content-Type": "text/html" } });
      const body = answer >= 400 ? { detail: "Value out of range" } : {};
      return new Response(JSON.stringify(body), { status: answer, headers: { "Content-Type": "application/json" } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the outbox", () => {
  it("sends a change straight away when it can", async () => {
    const outbox = await openApp();
    expect(await outbox.sendOrKeep(entry("a"))).toEqual({ kept: false });
    expect(sent).toEqual(["POST /api/v1/measurements"]);
    expect(outbox.waiting("u1")).toEqual([]);
  });

  it("keeps changes without a connection, after a restart too, and sends them in order", async () => {
    online = false;
    let outbox = await openApp();
    expect(await outbox.sendOrKeep(entry("a"))).toEqual({ kept: true });
    online = true;
    // Earlier changes go first, so a later one waits behind them even with a connection.
    expect(await outbox.sendOrKeep(entry("b"))).toEqual({ kept: true });
    expect(sent).toEqual([]);

    outbox = await openApp();
    expect(outbox.waiting("u1").map((e) => e.id)).toEqual(["a", "b"]);
    expect(await outbox.flush("u1")).toEqual([["measurements"], ["measurements"]]);
    expect(outbox.waiting("u1")).toEqual([]);
  });

  it("keeps a change the server can't take right now", async () => {
    const outbox = await openApp();
    answers = ["down"];
    expect(await outbox.sendOrKeep(entry("a"))).toEqual({ kept: true });
    answers = [503];
    await outbox.flush("u1");
    expect(outbox.waiting("u1").map((e) => e.id)).toEqual(["a"]);
  });

  it("stops at a change that has to wait, and marks what the server refuses", async () => {
    online = false;
    const outbox = await openApp();
    for (const id of ["a", "b", "c"]) await outbox.sendOrKeep(entry(id));
    online = true;
    answers = [422, "down"];
    await outbox.flush("u1");
    expect(outbox.snapshot().map((e) => [e.id, e.refused ?? null])).toEqual([
      ["a", "Value out of range"],
      ["b", null],
      ["c", null],
    ]);
    await outbox.flush("u1");
    // Sent changes still show until the screens have refreshed.
    expect(outbox.snapshot().map((e) => [e.id, e.sent ?? false])).toEqual([
      ["a", false],
      ["b", true],
      ["c", true],
    ]);
    outbox.forgetSent("u1");
    // A refused change stays, to show, until it's discarded.
    expect(outbox.snapshot().map((e) => e.id)).toEqual(["a"]);
    expect(outbox.discard("a")).toBe(true);
    expect(outbox.snapshot()).toEqual([]);
  });

  it("reports a refusal straight away when the change was sent straight away", async () => {
    const outbox = await openApp();
    answers = [422];
    await expect(outbox.sendOrKeep(entry("a"))).rejects.toThrow("Value out of range");
    expect(outbox.snapshot()).toEqual([]);
  });

  it("counts undoing something already gone as done", async () => {
    const outbox = await openApp();
    answers = [404];
    const undo = entry("i1:undo", { method: "DELETE", path: "/api/v1/supplements/intakes/i1" });
    expect(await outbox.sendOrKeep(undo)).toEqual({ kept: false });
  });

  it("keeps a sent change until the screens refresh, without sending it again", async () => {
    online = false;
    const outbox = await openApp();
    await outbox.sendOrKeep(entry("a"));
    online = true;
    await outbox.flush("u1");
    expect(outbox.waiting("u1")).toEqual([]);
    expect(outbox.snapshot().map((e) => e.id)).toEqual(["a"]);
    await outbox.flush("u1");
    expect(sent).toEqual(["POST /api/v1/measurements"]);
    // Undoing it now has to go to the server: it's there already.
    expect(outbox.discard("a")).toBe(false);
    expect(outbox.snapshot()).toEqual([]);
  });

  it("keeps a change a captive portal answered for", async () => {
    const outbox = await openApp();
    answers = ["portal"];
    expect(await outbox.sendOrKeep(entry("a"))).toEqual({ kept: true });
    expect(outbox.waiting("u1").map((e) => e.id)).toEqual(["a"]);
  });

  it("sends the undo of a change that was on its way, after it", async () => {
    online = false;
    const outbox = await openApp();
    await outbox.sendOrKeep(entry("i1", { path: "/api/v1/supplements/intakes" }));
    online = true;
    let arrive!: () => void;
    hold = new Promise((resolve) => (arrive = resolve));
    const flushing = outbox.flush("u1");
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    // Undone while it's on its way: forgetting it isn't enough.
    expect(outbox.discard("i1")).toBe(false);
    const undo = entry("i1:undo", { method: "DELETE", path: "/api/v1/supplements/intakes/i1" });
    expect(await outbox.sendOrKeep(undo)).toEqual({ kept: true });
    arrive();
    await flushing;
    expect(sent).toEqual(["POST /api/v1/supplements/intakes", "DELETE /api/v1/supplements/intakes/i1"]);
  });

  it("only sends a person's own changes", async () => {
    online = false;
    const outbox = await openApp();
    await outbox.sendOrKeep(entry("a", { userId: "u2" }));
    online = true;
    await outbox.flush("u1");
    expect(sent).toEqual([]);
    expect(outbox.waiting("u2").map((e) => e.id)).toEqual(["a"]);
  });
});
