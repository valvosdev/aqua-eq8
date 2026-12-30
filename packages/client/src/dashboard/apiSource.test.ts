import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError, createApiSource, type DashboardSnapshot } from "..";

const zone = (number: number, state = "off", ends_at: string | null = null) =>
  ({ number, name: `Zone ${number}`, state, is_master: number === 1, ends_at, max_seconds: 3600 });
const home = { id: "l1", name: "Home", address: "", time_zone: "Europe/London" };
const garden = (state = "off", ends_at: string | null = null) =>
  ({ id: "d", name: "Garden", last_seen_at: "2027-04-02T06:00:00Z", location: home, clock: "saved", zones: [zone(1), zone(2, state, ends_at)] });
const command = (status: string, reason: string | null = null, kind = "on") =>
  ({ id: "c", device_id: "d", kind, zone_number: 2, seconds: 600, status, reason, created_at: "t1", settled_at: null });

/** The server: `answers` are for calls by "METHOD path"; each is a value or an error. */
function world() {
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  const server = { down: false, opened: 0, closed: 0, answers: {} as Record<string, unknown>, calls: [] as unknown[][] };
  const seen: DashboardSnapshot[] = [];
  const errors: Error[] = [];
  const source = createApiSource({
    open: async (_path, signal) => {
      if (server.down) throw new ApiError("unreachable");
      server.opened++;
      signal.addEventListener("abort", () => server.closed++);
      return new ReadableStream({ start: (controller) => void (stream = controller) });
    },
    request: async <T,>(method: string, path: string, body?: unknown) => {
      server.calls.push([method, path, body].filter((each) => each !== undefined));
      const answer = server.answers[`${method} ${path}`];
      if (answer instanceof Error) throw answer;
      return answer as T;
    },
  });
  const listen = () => source.subscribe((next) => seen.push(next), (error) => errors.push(error));
  const send = async (event: string, data: object) => {
    stream!.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    await pass(0);
  };
  const drop = async () => {
    server.down = true;
    stream!.error(new Error("gone"));
    await pass(0);
  };
  return { server, source, seen, errors, listen, send, drop, now: () => seen.at(-1)! };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const outcome = (promise: Promise<void>) => {
  const it = { is: "open" as unknown };
  promise.then(() => (it.is = "done"), (error: ApiError) => (it.is = error.code));
  return it;
};
const START = "POST /api/v1/devices/d/zones/2/commands";

beforeEach(() => void vi.useFakeTimers({ now: new Date("2027-04-02T06:30:00Z") }));
afterEach(() => void vi.useRealTimers());

async function connected(device: object = garden()) {
  const w = world();
  const close = w.listen();
  await pass(0);
  await w.send("snapshot", { devices: [device] });
  return { ...w, close };
}

test("shows what the controller reported, and says nothing about what nobody knows", async () => {
  const w = await connected();
  expect(w.seen).toHaveLength(1); // never first as old and then as new
  expect(w.now()).toMatchObject({ live: true, device: { name: "Garden", online: null, lastSeenAt: "2027-04-02T06:00:00Z" } });
  expect(w.now().controllers).toEqual([{ id: "d", name: "Garden", online: null, hasPlans: false }]);
  expect(w.now()).toMatchObject({ nextRuns: undefined, waterDays: undefined });
  expect(w.now().activity).toBeUndefined(); // a server from before it existed
  const run = { id: "r", zone_number: 2, source: "app", user: { id: "u", name: "Ana" }, started_at: "t1", ended_at: null };
  await w.send("device", { ...garden(), activity: [run] });
  expect(w.now().activity).toEqual([{ id: "r", zoneNumber: 2, source: "app", user: { id: "u", name: "Ana" }, startedAt: "t1", endedAt: null }]);
  const run2 = { slot: 1, name: "Lawn", starts_at: "2027-04-03T06:30:00Z", utc_offset_seconds: 0 };
  await w.send("device", { ...garden(), id: "e", online: false, next_runs: [run2] });
  expect(w.now().controllers[1]).toMatchObject({ id: "e", online: false, hasPlans: true });
  await w.send("device", garden("on"));
  expect(w.now().zones[1]).toMatchObject({ state: "on", endsAt: null });
  expect(w.now().zones[0]).toMatchObject({ isMaster: true, state: "unknown" }); // the firmware never reports it
});

test("an account without a controller", async () => {
  const w = world();
  w.listen();
  await pass(0);
  await w.send("snapshot", { devices: [] });
  expect(w.now()).toMatchObject({ device: null, zones: [] });
  await expect(w.source.stopAll()).rejects.toMatchObject({ code: "device_not_found" });
});

test("a start is done when the controller has reported it, and changes nothing before", async () => {
  const w = await connected();
  w.server.answers[START] = command("sent");
  const start = outcome(w.source.startZone(2, 600));
  await pass(500);
  expect(w.server.calls).toEqual([["POST", "/api/v1/devices/d/zones/2/commands", { action: "on", seconds: 600 }]]);
  expect(start.is).toBe("open");
  expect(w.now().zones[1]!.state).toBe("off");
  await w.send("device", garden("on"));
  await w.send("command", command("done"));
  expect(start.is).toBe("done");
  expect(w.server.calls).toHaveLength(1); // no need to ask
});

test("the result may overtake the answer that names the command", async () => {
  const w = await connected();
  let answer = (_: unknown) => {};
  w.server.answers[START] = new Promise((resolve) => (answer = resolve));
  const start = outcome(w.source.startZone(2, 600));
  await w.send("command", command("done"));
  answer(command("sent"));
  await pass(0);
  expect(start.is).toBe("done");
});

test("why a command failed", async () => {
  for (const [result, expected] of [
    [command("failed", "no_answer"), "device_no_answer"],
    [command("failed", "broker_unavailable"), "broker_unavailable"],
    [command("failed", "superseded"), "done"], // stopped while starting, which is what the user wanted
    [command("failed", "superseded", "off"), "device_no_answer"],
  ] as const) {
    const w = await connected();
    w.server.answers[START] = command("sent");
    const start = outcome(w.source.startZone(2, 600));
    await pass(0);
    await w.send("command", result);
    expect(start.is).toBe(expected);
  }
  const w = await connected();
  w.server.answers[START] = new ApiError("zone_already_on", 409);
  await expect(w.source.startZone(2, 600)).rejects.toMatchObject({ code: "zone_already_on" });
});

test("without live updates: old, still stoppable, and the result is asked for", async () => {
  const w = await connected(garden("on", "2027-04-02T06:40:00Z"));
  await pass(20_000);
  await w.drop();
  expect(w.now()).toMatchObject({ live: false, updatedAt: "2027-04-02T06:30:00.000Z" });
  w.server.answers["POST /api/v1/devices/d/stop"] = command("sent", null, "stop");
  w.server.answers["GET /api/v1/commands/c"] = command("sent", null, "stop");
  const stop = outcome(w.source.stopAll());
  await pass(2_000);
  expect(stop.is).toBe("open");
  w.server.answers["GET /api/v1/commands/c"] = command("done", null, "stop");
  w.server.answers["GET /api/v1/devices"] = { devices: [garden("off")] };
  await pass(2_000);
  expect(stop.is).toBe("done");
  expect(w.now().zones[1]!.state).toBe("off");
  expect(w.now().live).toBe(false);
});

test("a server that goes away after taking the command: an end after three questions", async () => {
  const w = await connected();
  w.server.answers[START] = command("sent");
  w.server.answers["GET /api/v1/commands/c"] = new ApiError("unreachable");
  const start = outcome(w.source.startZone(2, 600));
  await pass(5_900);
  expect(start.is).toBe("open");
  await pass(200);
  expect(start.is).toBe("unreachable");
});

test("a command that never settles gives up", async () => {
  const w = await connected();
  w.server.answers[START] = w.server.answers["GET /api/v1/commands/c"] = command("sent");
  const start = outcome(w.source.startZone(2, 600));
  await pass(80_000);
  expect(start.is).toBe("open");
  await pass(15_000);
  expect(start.is).toBe("device_no_answer");
});

test("a first connection that fails is an error, and recovers by itself", async () => {
  const w = world();
  w.server.down = true;
  w.listen();
  await pass(0);
  expect(w.errors).toMatchObject([{ code: "unreachable" }]);
  w.server.down = false;
  await pass(1_500);
  await w.send("snapshot", { devices: [garden()] });
  expect(w.now().live).toBe(true);
  w.errors.length = 0;
  await w.drop();
  await pass(60_000);
  expect(w.errors).toEqual([]); // something is known, so it is only old
});

test("connected only while someone listens, and old until the next connection stands", async () => {
  const w = await connected(garden("on"));
  w.close();
  await pass(0);
  expect([w.server.opened, w.server.closed]).toEqual([1, 1]);
  const before = w.seen.length;
  w.listen();
  expect(w.seen).toHaveLength(before + 1);
  expect(w.now()).toMatchObject({ live: false, zones: [{}, { state: "on" }] });
  await pass(0);
  await w.send("snapshot", { devices: [garden("off")] });
  expect(w.now()).toMatchObject({ live: true, zones: [{}, { state: "off" }] });
  expect(w.server.opened).toBe(2);
});

test("setting up: adds a controller only if there is none, and hands on what the server says", async () => {
  const settings = { tenant_id: "T", device_id: "7", mqtt_url: "mqtts://b", timezone: "UTC0", master_ch: 0, master_delay: 5 };
  const SETUP = "POST /api/v1/devices/d/setup";
  const setup = ["POST", "/api/v1/devices/d/setup"];

  const { source, server, send, now } = await connected();
  server.answers = { [SETUP]: settings };
  expect(await source.prepareSetup("Garden", "l1")).toEqual(settings);
  expect(server.calls).toEqual([setup]);

  await send("snapshot", { devices: [] });
  server.calls.length = 0;
  server.answers = { [SETUP]: settings, "POST /api/v1/devices": { ...garden(), last_seen_at: null } };
  await source.prepareSetup("Garden", "l1");
  expect(server.calls).toEqual([["POST", "/api/v1/devices", { name: "Garden", location_id: "l1" }], setup]);
  expect(now().device).toMatchObject({ id: "d", lastSeenAt: null });

  // Another phone was faster.
  await send("snapshot", { devices: [] });
  server.answers = {
    [SETUP]: settings, "POST /api/v1/devices": new ApiError("device_exists", 409), "GET /api/v1/devices": { devices: [garden()] },
  };
  expect(await source.prepareSetup("Garden", "l1")).toEqual(settings);

  await send("snapshot", { devices: [] });
  server.answers = { "POST /api/v1/devices": new ApiError("setup_unavailable", 503) };
  await expect(source.prepareSetup("Garden", "l1")).rejects.toMatchObject({ code: "setup_unavailable" });
  expect(now().device).toBeNull();
});

test("a controller from before locations gets one before it is set up", async () => {
  const { source, server, send } = await connected();
  await send("snapshot", { devices: [{ ...garden(), location: null }] });
  server.calls.length = 0;
  await source.prepareSetup("Garden", "l1");
  expect(server.calls).toEqual([["PUT", "/api/v1/devices/d/location", { location_id: "l1" }], ["POST", "/api/v1/devices/d/setup"]]);
});

test("locations are saved on the server, and the controller shows the change at once", async () => {
  const { source, server, now } = await connected();
  const input = { name: "Cottage", address: "", timeZone: "Europe/London" };
  const body = { name: "Cottage", address: "", time_zone: "Europe/London" };
  server.calls.length = 0;
  server.answers = { "PUT /api/v1/locations/l1": { id: "l1", ...body } };
  expect(await source.saveLocation(input, "l1")).toEqual({ id: "l1", ...input });
  expect(server.calls).toEqual([["PUT", "/api/v1/locations/l1", body]]);
  // Another name isn't something the controller has to hear about.
  expect(now().device).toMatchObject({ location: { name: "Cottage" }, clockWaiting: false });

  await source.moveController({ id: "l2", name: "Cabin", address: "", timeZone: "America/New_York" });
  expect(server.calls.at(-1)).toEqual(["PUT", "/api/v1/devices/d/location", { location_id: "l2" }]);
  expect(now().device).toMatchObject({ location: { name: "Cabin" }, clockWaiting: true });

  // Nothing changes on screen when the server refuses.
  server.answers = { "PUT /api/v1/devices/d/location": new ApiError("location_not_found", 404) };
  await expect(source.moveController({ id: "l3", ...input })).rejects.toMatchObject({ code: "location_not_found" });
  expect(now().device?.location?.name).toBe("Cabin");
});
