/** `waiting`: the master valve is opening first. */
export type ZoneState = "off" | "waiting" | "on";

export interface Zone {
  /** 1 to 8. */
  number: number;
  name: string;
  /** What the device last reported. */
  state: ZoneState;
  /** Opens by itself while another zone needs water, and can't be started alone. */
  isMaster: boolean;
  /** UTC. */
  endsAt: string | null;
}

export interface Activity {
  id: string;
  zoneNumber: number;
  kind: "on" | "off";
  source: "app" | "button" | "schedule";
  at: string;
}

export interface DashboardSnapshot {
  device: { id: string; name: string; online: boolean; lastSeenAt: string } | null;
  zones: Zone[];
  nextRun: { scheduleName: string; startsAt: string } | null;
  /** Newest first. */
  activity: Activity[];
}

/**
 * Where the dashboard gets its data and sends its commands. The demo is one; the API will be another.
 * A command resolves once the device has answered, after the snapshot that shows the result. It rejects if no answer comes.
 */
export interface DashboardSource {
  subscribe(onChange: (snapshot: DashboardSnapshot) => void, onError: (error: Error) => void): () => void;
  startZone(zone: number, seconds: number): Promise<void>;
  stopZone(zone: number): Promise<void>;
  stopAll(): Promise<void>;
}
