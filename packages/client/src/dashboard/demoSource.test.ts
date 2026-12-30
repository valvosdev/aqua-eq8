import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createDemoSource, type DashboardSnapshot, type DemoMode } from "..";

beforeEach(() => void vi.useFakeTimers({ now: new Date("2027-05-01T10:00:00Z") }));
afterEach(() => void vi.useRealTimers());

async function open(mode?: DemoMode) {
  const source = createDemoSource(mode);
  const seen: { now?: DashboardSnapshot; error?: Error } = {};
  const close = source.subscribe((next) => (seen.now = next), (error) => (seen.error = error));
  await vi.advanceTimersByTimeAsync(400);
  const zone = (number: number) => seen.now!.zones[number - 1]!;
  return { source, seen, close, zone, state: (number: number) => zone(number).state };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test("eight zones, all off, with a next run and activity", async () => {
  const { seen } = await open();
  expect(seen.now!.device).toMatchObject({ online: true });
  expect(seen.now!.zones.map((zone) => [zone.number, zone.state, zone.isMaster])).toEqual(
    [1, 2, 3, 4, 5, 6, 7, 8].map((number) => [number, "off", number === 1]),
  );
  const starts = seen.now!.nextRuns!.map(({ startsAt }) => Date.parse(startsAt));
  expect(starts).toHaveLength(3);
  expect(starts[0]).toBeGreaterThan(Date.now());
  expect(starts).toEqual([...starts].sort());
  expect(seen.now!.waterDays).toHaveLength(7);
  expect(seen.now!.activity![0]).toMatchObject({ zoneNumber: 3, source: "button", endedAt: expect.any(String) });
});

test("a zone waits for the master valve, runs, and turns off by itself", async () => {
  const { source, state, zone, seen } = await open();
  const started = source.startZone(2, 600);
  await pass(399);
  expect(state(2)).toBe("off");
  await pass(1);
  await started;
  expect([state(1), state(2)]).toEqual(["on", "waiting"]);
  await pass(4_999);
  expect(state(2)).toBe("waiting");
  await pass(1);
  expect(state(2)).toBe("on");
  expect(Date.parse(zone(2).endsAt!) - Date.now()).toBe(600_000);
  expect(seen.now!.activity![0]).toMatchObject({ zoneNumber: 2, source: "app", endedAt: null });
  await pass(600_000);
  expect([state(1), state(2)]).toEqual(["off", "off"]);
  expect(seen.now!.activity![0]).toMatchObject({ zoneNumber: 2, endedAt: new Date().toISOString() });
});

test("the master stays on until the last zone stops; stop all stops waiting ones too", async () => {
  const { source, state, seen } = await open();
  void source.startZone(2, 600);
  await pass(6_000);
  void source.startZone(3, 600);
  await pass(400);
  void source.stopZone(2);
  await pass(400);
  expect([state(1), state(2), state(3)]).toEqual(["on", "off", "waiting"]);
  void source.stopAll();
  await pass(400);
  expect(seen.now!.zones.every((zone) => zone.state === "off")).toBe(true);
  expect(seen.now!.activity![0]).toMatchObject({ zoneNumber: 2, endedAt: expect.any(String) }); // zone 3 never opened
  await pass(10_000);
  expect(state(3)).toBe("off");
});

test("stop all wins over a start sent just before it", async () => {
  const { source, state } = await open();
  void source.startZone(2, 600);
  void source.stopAll();
  await pass(10_000);
  expect(state(2)).toBe("off");
});

test("a phone that slept through the end shows the zone off", async () => {
  const { source, close } = await open();
  void source.startZone(2, 60);
  await pass(6_000);
  close();
  expect(vi.getTimerCount()).toBe(0);
  vi.setSystemTime(Date.now() + 3_600_000);
  let now: DashboardSnapshot | undefined;
  source.subscribe((next) => (now = next), () => undefined);
  await pass(400);
  expect(now!.zones[1]!.state).toBe("off");
  expect(Date.parse(now!.activity![0]!.endedAt!)).toBeLessThan(Date.now() - 3_000_000);
});

test("a device that doesn't answer: 5 seconds, and nothing changed", async () => {
  const { source, state } = await open("failing");
  expect(state(2)).toBe("on");
  const result = source.stopZone(2).catch((error: unknown) => error);
  await pass(5_000);
  expect(await result).toMatchObject({ code: "device_no_answer" });
  expect(state(2)).toBe("on");
});

test("offline: the last known state, seen some time ago, and no commands", async () => {
  const { source, state, seen } = await open("offline");
  expect(seen.now!.device!.online).toBe(false);
  expect(Date.parse(seen.now!.device!.lastSeenAt!)).toBeLessThan(Date.now() - 60_000);
  expect(state(2)).toBe("on");
  await expect(source.stopAll()).rejects.toMatchObject({ code: "device_offline" });
});

test("empty, loading and error", async () => {
  expect((await open("empty")).seen.now).toMatchObject({ device: null, zones: [] });
  expect((await open("loading")).seen).toEqual({});
  expect((await open("error")).seen.error).toBeInstanceOf(Error);
});

test("the master valve can't be started by itself", async () => {
  const { source } = await open();
  await expect(source.startZone(1, 600)).rejects.toThrow("can't be switched");
});
