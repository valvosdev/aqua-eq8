import { ApiError } from "../api/error";
import type { Activity, DashboardSnapshot, DashboardSource, Zone } from "./source";

export const DEMO_MODES = ["normal", "offline", "failing", "empty", "loading", "error"] as const;
export type DemoMode = (typeof DEMO_MODES)[number];

/** How long the pretend device takes to answer. */
const ANSWER_MS = 400;
/** After this long without an answer a command has failed. */
const NO_ANSWER_MS = 5_000;
/** The firmware's pause between opening the master valve and the zone. */
const MASTER_DELAY_MS = 5_000;
const MINUTE = 60_000;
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
    if (mode === "empty") return { ...now, device: null, zones: [], nextRun: null, activity: [] };
    const tomorrow = new Date(created);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(6, 0, 0, 0);
    const state = (zone: DemoZone): Zone["state"] => (zone.endsAt ? "on" : zone.opensAt ? "waiting" : "off");
    const busy = others.some((zone) => state(zone) !== "off");
    return {
      ...now,
      device: { id: "demo", name: "Home garden", online, lastSeenAt: at(online ? Date.now() : created - 3 * MINUTE) },
      zones: zones.map((zone) => ({
        number: zone.number,
        name: zone.name,
        state: zone === master ? (busy ? "on" : "off") : state(zone),
        isMaster: zone === master,
        endsAt: zone.endsAt ? at(zone.endsAt) : null,
      })),
      nextRun: { scheduleName: "Morning lawns", startsAt: tomorrow.toISOString() },
      activity: activity.map((run) => ({ ...run })).sort((a, b) => b.startedAt.localeCompare(a.startedAt) || Number(b.id) - Number(a.id)).slice(0, 6),
    };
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
    stopAll: () => command(() => others.forEach((zone) => close(zone, Date.now()))),
  };
}
