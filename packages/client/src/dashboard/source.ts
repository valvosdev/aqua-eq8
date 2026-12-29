/** `waiting`: the master valve is opening first. `unknown`: the controller doesn't report it. */
export type ZoneState = "off" | "waiting" | "on" | "unknown";

export interface Zone {
  /** 1 to 8. */
  number: number;
  name: string;
  /** What the device last reported. */
  state: ZoneState;
  /** Opens by itself while another zone needs water, and can't be started alone. */
  isMaster: boolean;
  /** UTC. Null too for a zone that a button or a schedule opened. */
  endsAt: string | null;
}

/** One time that a zone was open, as the controller reported it. */
export interface Activity {
  id: string;
  zoneNumber: number;
  /** `controller`: a button or a schedule, and nobody knows which. */
  source: "app" | "button" | "schedule" | "controller";
  /** Who started it in the app, if known. */
  user: { id: string; name: string } | null;
  startedAt: string;
  /** Null while the zone is on. */
  endedAt: string | null;
}

export interface DashboardSnapshot {
  device: {
    id: string;
    name: string;
    /** Null: the controller doesn't report it. */
    online: boolean | null;
    /** Null: it never reported anything. */
    lastSeenAt: string | null;
  } | null;
  /** False: changes don't arrive at the moment, so this may be old. */
  live: boolean;
  /** When the server was last heard. */
  updatedAt: string;
  zones: Zone[];
  /** Null: nothing is scheduled. Left out: unknown. */
  nextRun?: { scheduleName: string; startsAt: string } | null;
  /** Newest first. Left out: unknown. */
  activity?: Activity[];
}

/**
 * Where the dashboard gets its data and sends its commands. The API is one, the demo another.
 * A command resolves once the device has answered, after the snapshot that shows the result. It rejects if no answer comes.
 */
export interface DashboardSource {
  subscribe(onChange: (snapshot: DashboardSnapshot) => void, onError: (error: Error) => void): () => void;
  startZone(zone: number, seconds: number): Promise<void>;
  stopZone(zone: number): Promise<void>;
  stopAll(): Promise<void>;
}
