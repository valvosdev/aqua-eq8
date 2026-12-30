import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError, createLiveUpdates, type LiveUpdates } from "..";

const zone = { number: 3, name: "Zone 3", state: "on", is_master: false, ends_at: "2027-04-02T06:41:10Z", max_seconds: 3600 };
const device = { id: "d", name: "Gärten", last_seen_at: null, zones: [zone] };
const command = {
  id: "c", device_id: "d", kind: "on", zone_number: 3, seconds: 600, status: "done", reason: null, created_at: "t1", settled_at: "t2",
};
const event = (name: string, data: object) => new TextEncoder().encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
const snapshot = event("snapshot", { devices: [device] });

/** A server that hands out one connection per call, or refuses with `refusal`. */
function world() {
  const connections: { controller: ReadableStreamDefaultController<Uint8Array>; signal: AbortSignal }[] = [];
  const heard: unknown[][] = [];
  const server = { refusal: undefined as Error | undefined, tries: 0 };
  const live: LiveUpdates = createLiveUpdates({
    random: () => 0.5, // waits exactly 1, 2, 4 … seconds
    open: async (_path, signal) => {
      server.tries++;
      if (server.refusal) throw server.refusal;
      return new ReadableStream({ start: (controller) => void connections.push({ controller, signal }) });
    },
    handlers: {
      onSnapshot: (devices) => heard.push(["snapshot", devices]),
      onDevice: (d) => heard.push(["device", d]),
      onCommand: (c) => heard.push(["command", c]),
      onLive: (now) => heard.push(["live", now]),
    },
  });
  const latest = () => connections.at(-1)!;
  const send = async (piece: Uint8Array) => {
    latest().controller.enqueue(piece);
    await vi.advanceTimersByTimeAsync(0);
  };
  /** What was heard since the last call. */
  const news = () => heard.splice(0).map(([name, value]) => (typeof value === "boolean" ? `${name} ${value}` : name));
  return { live, server, connections, latest, send, heard, news };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

async function connected() {
  const w = world();
  w.live.start();
  await pass(0);
  await w.send(snapshot);
  expect(w.news()).toEqual(["snapshot", "live true"]);
  return w;
}

test("passes on what the server sends", async () => {
  const w = world();
  w.live.start();
  w.live.start(); // no second connection
  await pass(0);
  await w.send(snapshot);
  expect(w.heard.splice(0)).toEqual([
    ["snapshot", [{
      id: "d", name: "Gärten", lastSeenAt: null, online: null, location: null, clockWaiting: false,
      zones: [{ number: 3, name: "Zone 3", state: "on", isMaster: false, endsAt: "2027-04-02T06:41:10Z", maxSeconds: 3600 }],
    }]],
    ["live", true],
  ]);
  await w.send(event("command", command));
  expect(w.heard.splice(0)).toEqual([["command", {
    id: "c", deviceId: "d", kind: "on", zoneNumber: 3, seconds: 600, status: "done", reason: null, createdAt: "t1", settledAt: "t2",
  }]]);
  await w.send(event("something_new", { a: 1 }));
  await w.send(event("ping", {}));
  expect(w.news()).toEqual([]);

  const bytes = event("device", device); // cut in the middle of "ä"
  const cut = bytes.indexOf(0xc3) + 1;
  await w.send(bytes.slice(0, cut));
  await w.send(bytes.slice(cut));
  expect(w.heard.splice(0)).toMatchObject([["device", { name: "Gärten" }]]);
  expect(w.connections).toHaveLength(1);
});

test("a silent connection is dropped after 60 seconds", async () => {
  const w = await connected();
  await pass(50_000);
  await w.send(event("ping", {}));
  await pass(59_000);
  expect(w.news()).toEqual([]);
  await pass(1_000);
  expect(w.news()).toEqual(["live false"]);
  expect(w.latest().signal.aborted).toBe(true);
  await pass(1_000);
  await w.send(snapshot);
  expect(w.news()).toEqual(["snapshot", "live true"]);
});

test("waits longer after each failure, up to 30 seconds", async () => {
  const w = await connected();
  w.server.refusal = new ApiError("unreachable");
  w.latest().controller.error(new TypeError("network"));
  await pass(0);
  expect(w.news()).toEqual(["live false"]);
  w.server.tries = 0;
  for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
    await pass(seconds * 1000 - 1);
    expect(w.server.tries).toBe(0);
    await pass(1);
    expect(w.server.tries).toBe(1);
    w.server.tries = 0;
  }
  expect(w.news()).toEqual([]);
});

test("the server's own end after ten minutes shows nothing as old", async () => {
  const w = await connected();
  for (let i = 0; i < 24; i++) {
    await pass(25_000);
    await w.send(event("ping", {}));
  }
  w.latest().controller.close();
  await pass(0);
  expect(w.connections).toHaveLength(2);
  await w.send(snapshot);
  expect(w.news()).toEqual(["snapshot"]);
});

test("a server that ends every stream at once isn't stormed", async () => {
  const w = await connected();
  w.latest().controller.close();
  await pass(0);
  expect(w.news()).toEqual(["live false"]);
  expect(w.connections).toHaveLength(1);
  await pass(1_000);
  await w.send(snapshot);
  w.latest().controller.close();
  await pass(1_999);
  expect(w.connections).toHaveLength(2);
  await pass(1);
  expect(w.connections).toHaveLength(3);
});

test("an unreadable event starts over with a new snapshot", async () => {
  const w = await connected();
  await w.send(new TextEncoder().encode("event: device\ndata: {\n\n"));
  expect(w.news()).toEqual(["live false"]);
  await pass(1_000);
  expect(w.connections).toHaveLength(2);
});

test("stops when the session has ended, and starts again after signing in", async () => {
  const w = await connected();
  w.server.refusal = new ApiError("invalid_session", 401);
  w.latest().controller.close();
  await pass(1_000);
  expect(w.server.tries).toBe(2);
  await pass(600_000);
  expect(w.server.tries).toBe(2);
  expect(w.news()).toEqual(["live false"]);
  w.server.refusal = undefined;
  w.live.start();
  await pass(0);
  await w.send(snapshot);
  expect(w.news()).toEqual(["snapshot", "live true"]);
});

test("stop and start, as when the app goes to the background and comes back", async () => {
  const w = await connected();
  w.live.stop();
  expect(w.latest().signal.aborted).toBe(true);
  expect(w.news()).toEqual(["live false"]);
  await pass(600_000);
  expect(w.connections).toHaveLength(1);
  w.live.start();
  await pass(0);
  await w.send(snapshot);
  expect(w.news()).toEqual(["snapshot", "live true"]);

  w.latest().controller.error(new TypeError("network"));
  await pass(500); // while waiting for the next try
  w.live.stop();
  w.live.start();
  await pass(0);
  expect(w.connections).toHaveLength(3);
  await pass(60_000 - 1);
  expect(w.connections).toHaveLength(3); // the first wait is forgotten
});
