import { ApiError } from "../api/error";
import type { Activity, Location, NextRun, Schedule, WaterDay } from "../dashboard/source";
import { createEventReader } from "./eventReader";

export interface DeviceZone {
  /** 1 to 8. */
  number: number;
  name: string;
  /** What the device last reported. */
  state: "off" | "on";
  isMaster: boolean;
  /** UTC. Null too for a zone that a button or a schedule opened. */
  endsAt: string | null;
  maxSeconds: number;
}

export interface Device {
  id: string;
  name: string;
  /** Null: never heard of. */
  lastSeenAt: string | null;
  /** Whether it is connected. Null: its firmware doesn't report it. */
  online: boolean | null;
  /** Null for a controller from before there were locations. */
  location: Location | null;
  /** It doesn't run by its location's clock yet. */
  clockWaiting: boolean;
  zones: DeviceZone[];
  /** The last waterings, newest first. An older server doesn't send them. */
  activity?: Activity[];
  schedules?: Schedule[];
  /** Empty: nothing is scheduled. Left out: unknown. */
  nextRuns?: NextRun[];
  waterDays?: WaterDay[];
}

export type CommandStatus = "pending" | "sent" | "done" | "failed";

export interface Command {
  id: string;
  deviceId: string;
  kind: "on" | "off" | "stop";
  zoneNumber: number | null;
  seconds: number | null;
  status: CommandStatus;
  /** `no_answer`, `superseded` or `broker_unavailable`. */
  reason: string | null;
  createdAt: string;
  settledAt: string | null;
}

export interface LiveHandlers {
  /** Everything there is. It replaces what was known before. */
  onSnapshot: (devices: Device[]) => void;
  /** One device's whole state. */
  onDevice: (device: Device) => void;
  onCommand: (command: Command) => void;
  /** False: what is shown may be old. True: a snapshot has just come. `heardAt`: when the server last sent anything. */
  onLive: (live: boolean, heardAt: number) => void;
  /** A connection failed. Another try follows by itself. */
  onFailure?: (error: unknown) => void;
}

export type LiveUpdates = ReturnType<typeof createLiveUpdates>;

/** The server sends a ping every 25 seconds. */
const SILENCE_MS = 60_000;
const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 30_000;
/** A connection that held this long was a good one: waiting starts from the beginning. */
const GOOD_MS = 10_000;

interface Options {
  /** Opens the stream: the session manager's `open`. */
  open: (path: string, signal: AbortSignal) => Promise<ReadableStream<Uint8Array>>;
  handlers: LiveHandlers;
  random?: () => number;
}

/**
 * Follows what the account's controllers report. Start it when signed in and in the foreground, stop it in the background.
 * It connects again by itself. When nobody is signed in it stops, and needs another start after the next sign-in.
 */
export function createLiveUpdates({ open, handlers, random = Math.random }: Options) {
  let running: AbortController | undefined;
  let live = false;
  let heardAt = 0;

  function setLive(next: boolean) {
    if (live === next) return;
    live = next;
    handlers.onLive(next, heardAt);
  }

  function handle(name: string, data: string) {
    const body = JSON.parse(data);
    if (name === "snapshot") {
      handlers.onSnapshot(body.devices.map(toDevice));
      setLive(true);
    }
    if (name === "device") handlers.onDevice(toDevice(body));
    if (name === "command") handlers.onCommand(toCommand(body));
  }

  /** Reads one connection to its end. It throws if the end wasn't the server's wish. */
  async function follow(signal: AbortSignal) {
    const connection = new AbortController();
    const stop = () => connection.abort();
    signal.addEventListener("abort", stop, { once: true });
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let silence: ReturnType<typeof setTimeout> | undefined;
    // Racing it ends the wait even where aborting doesn't reach the reader.
    const aborted = new Promise<never>((_, reject) => {
      connection.signal.addEventListener("abort", () => reject(new ApiError("unreachable")), { once: true });
    });
    aborted.catch(() => undefined);
    try {
      reader = (await open("/api/v1/stream", connection.signal)).getReader();
      const decoder = new TextDecoder();
      const read = createEventReader();
      for (;;) {
        clearTimeout(silence);
        silence = setTimeout(stop, SILENCE_MS);
        const { done, value } = await Promise.race([reader.read(), aborted]);
        if (done) return;
        heardAt = Date.now();
        for (const event of read(decoder.decode(value, { stream: true }))) {
          if (signal.aborted) return;
          handle(event.name, event.data);
        }
      }
    } finally {
      clearTimeout(silence);
      signal.removeEventListener("abort", stop);
      connection.abort();
      reader?.cancel().catch(() => undefined);
    }
  }

  async function run(signal: AbortSignal) {
    let failures = 0;
    while (!signal.aborted) {
      const begun = Date.now();
      let clean = false;
      let failure: unknown = new ApiError("unreachable");
      try {
        await follow(signal);
        clean = true;
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.code === "invalid_session") {
          setLive(false);
          running = undefined; // nobody is signed in: the next start, after signing in, begins anew
          return;
        }
        failure = error;
      }
      if (signal.aborted) return;
      const good = Date.now() - begun >= GOOD_MS;
      if (good) failures = 0;
      // The server ends every stream after ten minutes. That is no lost connection, so nothing is shown as old.
      if (clean && good) continue;
      setLive(false);
      handlers.onFailure?.(failure);
      if (signal.aborted) return;
      const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** failures++);
      await pause(wait * (0.75 + random() / 2), signal);
    }
  }

  return {
    start() {
      if (running) return;
      running = new AbortController();
      void run(running.signal);
    },
    /** Handlers hear nothing more until the next start, except that what is shown may be old. */
    stop() {
      running?.abort();
      running = undefined;
      setLive(false);
    },
  };
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

// `any` is the JSON the API sends.
export const toDevice = (d: any): Device => ({
  id: d.id,
  name: d.name,
  lastSeenAt: d.last_seen_at,
  online: d.online ?? null,
  location: d.location ? toLocation(d.location) : null,
  clockWaiting: d.clock === "waiting",
  zones: d.zones.map((z: any) => ({
    number: z.number, name: z.name, state: z.state, isMaster: z.is_master, endsAt: z.ends_at, maxSeconds: z.max_seconds,
  })),
  activity: d.activity?.map((a: any) => ({
    id: a.id, zoneNumber: a.zone_number, source: a.source, user: a.user, startedAt: a.started_at, endedAt: a.ended_at,
  })),
  schedules: d.schedules?.map(toSchedule),
  nextRuns: d.next_runs?.map(toNextRun),
  waterDays: d.water_days,
});

export const toLocation = (l: any): Location => ({ id: l.id, name: l.name, address: l.address, timeZone: l.time_zone });

const toNextRun = (r: any): NextRun => ({
  slot: r.slot, scheduleName: r.name, startsAt: r.starts_at, utcOffsetSeconds: r.utc_offset_seconds,
});

export const toSchedule = (s: any): Schedule => ({
  slot: s.slot,
  name: s.name,
  isActive: s.is_active,
  startTime: s.start_time,
  days: s.days,
  pauseSeconds: s.pause_seconds,
  steps: s.steps.map((step: any) => ({ zoneNumber: step.zone_number, seconds: step.seconds })),
  status: s.status,
  waitingSince: s.waiting_since,
});

export const toCommand = (c: any): Command => ({
  id: c.id,
  deviceId: c.device_id,
  kind: c.kind,
  zoneNumber: c.zone_number,
  seconds: c.seconds,
  status: c.status,
  reason: c.reason,
  createdAt: c.created_at,
  settledAt: c.settled_at,
});
