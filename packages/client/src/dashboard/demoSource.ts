import { ApiError } from "../api/error";
import { createDemoFinder } from "../setup/finder";
import { hasPlans } from "../schedules/plan";
import { ownTimeZone } from "../locations/timeZones";
import type { Activity, Controller, DashboardSnapshot, DashboardSource, Location, NextRun, Plan, Schedule, WaterDay, Zone } from "./source";

export const DEMO_MODES = ["normal", "partly", "offline", "failing", "empty", "loading", "error"] as const;
export type DemoMode = (typeof DEMO_MODES)[number];

/** How long the pretend device takes to answer. */
const ANSWER_MS = 400;
/** After this long without an answer a command has failed. */
const NO_ANSWER_MS = 5_000;
/** How long the pretend device takes to confirm a schedule. */
const CONFIRM_MS = 1_500;
/** How long a pretend controller takes from the Wi-Fi to its first report. */
const FIRST_REPORT_MS = 2_000;
/** The firmware's pause between opening the master valve and the zone. */
const MASTER_DELAY_MS = 5_000;
const MINUTE = 60_000;
const TIME_ZONES = ["America/New_York", "Asia/Tokyo", "Europe/Chisinau", "Europe/London", "Europe/Paris", "UTC"];
const NAMES = ["Master valve", "Front lawn", "Roses", "Vegetables", "Back lawn", "Hedge", "Herbs", "Fruit trees"];

interface DemoZone {
  number: number;
  name: string;
  source: Activity["source"];
  /** Set while waiting. */
  opensAt?: number;
  /** Set while on. */
  endsAt?: number;
  runMs: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A pretend controller. It talks to nothing, so it can't move a real valve. */
export function createDemoSource(mode: DemoMode = "normal"): DashboardSource {
  const created = Date.now();
  const online = mode !== "offline";
  const zones: DemoZone[] = NAMES.map((name, i) => ({ number: i + 1, name, source: "app", runMs: 0 }));
  const [master, ...others] = zones as [DemoZone, ...DemoZone[]];
  const listeners = new Set<(snapshot: DashboardSnapshot) => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let activity: Activity[] = [];
  let isEmpty = mode === "empty";
  let locations: Location[] = isEmpty
    ? []
    : [
        { id: "home", name: "Home", address: "1 High Street", timeZone: ownTimeZone(TIME_ZONES) || "UTC" },
        { id: "cabin", name: "Cabin", address: "", timeZone: "America/New_York" },
      ];
  let here = "home";
  let clockWaiting = false;

  const plan = (name: string, startTime: string | null, days: number[], steps: [zone: number, minutes: number][], isActive = true): Plan => ({
    name, startTime, days, isActive, pauseSeconds: 20, steps: steps.map(([zoneNumber, minutes]) => ({ zoneNumber, seconds: minutes * 60 })),
  });
  // Every other day from tomorrow, so that the next run is always tomorrow.
  const lawnDays = [1, 3, 5].map((ahead) => ((new Date(created).getDay() + ahead + 6) % 7) + 1).sort();
  const schedules: Schedule[] = [
    plan("Morning lawns", "06:00", lawnDays, [[2, 20], [5, 15]]),
    plan("Vegetables", "19:30", [1, 2, 3, 4, 5], [[4, 10], [7, 5]], false),
    plan("", null, [1, 2, 3, 4, 5, 6, 7], []),
    plan("", null, [1, 2, 3, 4, 5, 6, 7], []),
  ].map((each, i) => ({ ...each, slot: i + 1, status: "saved", waitingSince: null }));

  const at = (ms: number) => new Date(ms).toISOString();
  function record(zone: DemoZone, kind: "on" | "off", when: number) {
    const open = activity.find((run) => run.zoneNumber === zone.number && !run.endedAt);
    if (kind === "off" && open) open.endedAt = at(when);
    if (kind === "on")
      activity.push({ id: String(activity.length + 1), zoneNumber: zone.number, source: zone.source, user: null, startedAt: at(when), endedAt: null });
  }

  const past = (zone: number, minutesAgo: number, minutes: number, source: Activity["source"]) => {
    const it = { ...zones[zone - 1]!, source };
    record(it, "on", created - minutesAgo * MINUTE);
    record(it, "off", created - (minutesAgo - minutes) * MINUTE);
  };
  past(5, 26 * 60, 20, "schedule");
  past(3, 95, 10, "button");
  if (mode === "offline" || mode === "failing") {
    // Something to be unsure about, or to fail to stop.
    const lawn = zones[1]!;
    lawn.endsAt = created + 8 * MINUTE;
    record(lawn, "on", created - 4 * MINUTE);
  }

  function snapshot(): DashboardSnapshot {
    const now = { live: true, updatedAt: at(Date.now()) };
    if (isEmpty) return { ...now, controllers: [], device: null, zones: [], nextRuns: [], waterDays: [], activity: [], schedules: [] };
    const state = (zone: DemoZone): Zone["state"] => (zone.endsAt ? "on" : zone.opensAt ? "waiting" : "off");
    const busy = others.some((zone) => state(zone) !== "off");
    const next = schedules.every(({ status }) => status === "saved") ? { nextRuns: nextRuns(schedules) } : {};
    const controllers: Controller[] = [{ id: "demo", name: "Home garden", online, hasPlans: hasPlans({ ...next, schedules }) }];
    if (mode === "partly") controllers.push({ id: "other", name: "Allotment", online: false, hasPlans: false });
    return {
      ...now,
      ...next,
      controllers,
      device: { id: "demo", name: "Home garden", online, lastSeenAt: at(online ? Date.now() : created - 3 * MINUTE), location: locations.find(({ id }) => id === here) ?? null, clockWaiting },
      zones: zones.map((zone) => ({
        number: zone.number,
        name: zone.name,
        state: zone === master ? (busy ? "on" : "off") : state(zone),
        isMaster: zone === master,
        maxSeconds: 3600,
        endsAt: zone.endsAt ? at(zone.endsAt) : null,
      })),
      waterDays: waterDays(),
      schedules: schedules.map((schedule) => ({ ...schedule })),
      activity: activity.map((run) => ({ ...run })).sort((a, b) => b.startedAt.localeCompare(a.startedAt) || Number(b.id) - Number(a.id)).slice(0, 6),
    };
  }

  /** Made-up days, and what the zones of the demo did on top of it. */
  function waterDays(): WaterDay[] {
    const dateOf = (day: Date) => [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
    return [35, 0, 48, 35, 0, 15, 0].map((minutes, i) => {
      const day = new Date();
      day.setDate(day.getDate() - 6 + i);
      const runs = activity.filter((run) => dateOf(new Date(run.startedAt)) === dateOf(day));
      const ms = runs.reduce((sum, run) => sum + (run.endedAt ? Date.parse(run.endedAt) : Date.now()) - Date.parse(run.startedAt), 0);
      return { date: dateOf(day), seconds: minutes * 60 + Math.round(ms / 1000) };
    });
  }

  /** Brings the zones up to the clock, also after a phone has slept, and wakes up for the next change. */
  function advance() {
    clearTimeout(timer);
    if (!online) return;
    const now = Date.now();
    for (const zone of others) {
      if (zone.opensAt && zone.opensAt <= now) {
        record(zone, "on", zone.opensAt);
        zone.endsAt = zone.opensAt + zone.runMs;
        zone.opensAt = undefined;
      }
      if (zone.endsAt && zone.endsAt <= now) close(zone, zone.endsAt);
    }
    const next = Math.min(...others.map((zone) => zone.opensAt ?? zone.endsAt ?? Infinity));
    if (listeners.size > 0 && next !== Infinity) timer = setTimeout(publish, next - now);
  }

  function publish() {
    advance();
    const current = snapshot();
    listeners.forEach((listener) => listener(current));
  }

  function close(zone: DemoZone, when: number) {
    if (zone.endsAt) record(zone, "off", when); // one that only waited never opened
    zone.opensAt = zone.endsAt = undefined;
  }

  async function command(work: () => void) {
    if (!online) throw new ApiError("device_offline", 409);
    await sleep(mode === "failing" ? NO_ANSWER_MS : ANSWER_MS);
    if (mode === "failing") throw new ApiError("device_no_answer", 504);
    advance();
    work();
    publish();
  }

  /** The pretend controller takes over a new time zone after a moment. Its schedules stay by the clock of this phone. */
  function sendClock() {
    clockWaiting = true;
    publish();
    if (online) setTimeout(() => {
      clockWaiting = false;
      publish();
    }, CONFIRM_MS);
  }

  const find = (number: number) => {
    const zone = others.find((candidate) => candidate.number === number);
    if (!zone) throw new Error(`zone ${number} can't be switched`);
    return zone;
  };

  return {
    subscribe(onChange, onError) {
      if (mode === "loading") return () => undefined;
      const first = setTimeout(() => {
        if (mode === "error") return onError(new ApiError("unexpected", 503));
        listeners.add(onChange);
        advance();
        onChange(snapshot());
      }, ANSWER_MS);
      return () => {
        clearTimeout(first);
        listeners.delete(onChange);
        if (listeners.size === 0) clearTimeout(timer);
      };
    },
    startZone: async (number, seconds) => {
      const zone = find(number);
      await command(() => {
        if (zone.opensAt || zone.endsAt) return;
        Object.assign(zone, { source: "app", opensAt: Date.now() + MASTER_DELAY_MS, runMs: seconds * 1000 });
      });
    },
    stopZone: async (number) => {
      const zone = find(number);
      await command(() => close(zone, Date.now()));
    },
    renameZones: async (names) => {
      await sleep(ANSWER_MS);
      for (const zone of zones) {
        const name = names[zone.number];
        if (name !== undefined) zone.name = name.trim() || `Zone ${zone.number}`;
      }
      publish();
    },
    saveSchedule: async (slot, next) => {
      await sleep(ANSWER_MS);
      const saved = Date.now();
      schedules[slot - 1] = { ...next, slot, status: "waiting", waitingSince: at(saved) };
      publish();
      if (mode !== "normal" && mode !== "partly") return; // the server has it, but the controller doesn't answer
      setTimeout(() => {
        const schedule = schedules[slot - 1]!;
        if (schedule.waitingSince !== at(saved)) return;
        Object.assign(schedule, { status: "saved", waitingSince: null });
        publish();
      }, CONFIRM_MS);
    },
    prepareSetup: async (_name, locationId) => {
      await sleep(ANSWER_MS);
      here = locationId || here;
      return {};
    },
    locations: () => sleep(ANSWER_MS).then(() => [...locations]),
    timeZones: () => Promise.resolve([...new Set([...TIME_ZONES, Intl.DateTimeFormat().resolvedOptions().timeZone])].sort()),
    saveLocation: async (input, id) => {
      await sleep(ANSWER_MS);
      const before = locations.find((each) => each.id === id);
      const saved = { ...input, id: id ?? `new-${Date.now()}` };
      locations = before ? locations.map((each) => (each === before ? saved : each)) : [...locations, saved];
      if (id === here && before?.timeZone !== saved.timeZone) sendClock();
      else publish();
      return saved;
    },
    deleteLocation: async (id) => {
      await sleep(ANSWER_MS);
      if (id === here && !isEmpty) throw new ApiError("location_in_use", 409);
      locations = locations.filter((each) => each.id !== id);
    },
    moveController: async ({ id }) => {
      await sleep(ANSWER_MS);
      here = id;
      sendClock();
    },
    finder: createDemoFinder(() => {
      setTimeout(() => {
        isEmpty = false;
        publish();
      }, FIRST_REPORT_MS);
    }),
    stopAll: () => command(() => others.forEach((zone) => close(zone, Date.now()))),
  };
}

/** The next three starts, by the clock of this phone or browser. */
function nextRuns(schedules: Schedule[]): NextRun[] {
  const starts = schedules.flatMap(({ slot, name, isActive, startTime, days, steps }) => {
    if (!isActive || !startTime || steps.length === 0) return [];
    const [hours, minutes] = startTime.split(":").map(Number);
    return [0, 1, 2, 3, 4, 5, 6, 7].flatMap((ahead) => {
      const start = new Date();
      start.setDate(start.getDate() + ahead);
      start.setHours(hours!, minutes, 0, 0);
      if (start.getTime() <= Date.now() || !days.includes(start.getDay() || 7)) return [];
      return { slot, scheduleName: name, startsAt: start.toISOString(), utcOffsetSeconds: -start.getTimezoneOffset() * 60 };
    });
  });
  return starts.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3);
}
