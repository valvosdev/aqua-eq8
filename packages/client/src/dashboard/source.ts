import type { ControllerFinder, ControllerSettings } from "../setup/finder";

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
  /** How long it may run at most. */
  maxSeconds: number;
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

export interface ScheduleStep {
  zoneNumber: number;
  seconds: number;
}

/** What a schedule does: its zones one after another. */
export interface Plan {
  name: string;
  isActive: boolean;
  /** "06:30" by the controller's clock. Null: it only runs when started at the controller. */
  startTime: string | null;
  /** 1 is Monday, 7 is Sunday. */
  days: number[];
  pauseSeconds: number;
  steps: ScheduleStep[];
}

export interface Schedule extends Plan {
  /** 1 to 4. */
  slot: number;
  /** `saved`: the controller has it. */
  status: "waiting" | "saved";
  /** Null once it is saved, and for a controller that never reported its schedules. */
  waitingSince: string | null;
}

export interface NextRun {
  slot: number;
  scheduleName: string;
  startsAt: string;
  /** How far the controller's clock is ahead of UTC then. */
  utcOffsetSeconds: number;
}

/** How long the zones were open on one day, added up. */
export interface WaterDay {
  /** "2027-04-02", by the controller's clock. */
  date: string;
  seconds: number;
}

/** Where controllers stand. They run by its clock. */
export interface Location {
  id: string;
  name: string;
  /** Only for people to read. It can be empty. */
  address: string;
  /** Such as "Europe/London". */
  timeZone: string;
}

export type LocationInput = Omit<Location, "id">;

/** One of the account's controllers, as the bar at the top needs it. */
export interface Controller {
  id: string;
  name: string;
  /** Null: its firmware doesn't report it. */
  online: boolean | null;
  /** A schedule is going to start. */
  hasPlans: boolean;
}

export interface DashboardSnapshot {
  /** All of the account. The rest is about the first one. */
  controllers: Controller[];
  device: {
    id: string;
    name: string;
    /** Null: the controller doesn't report it. */
    online: boolean | null;
    /** Null: it never reported anything. */
    lastSeenAt: string | null;
    /** Null only for a controller from before there were locations. */
    location: Location | null;
    /** It doesn't run by its location's clock yet. */
    clockWaiting: boolean;
  } | null;
  /** False: changes don't arrive at the moment, so this may be old. */
  live: boolean;
  /** When the server was last heard. */
  updatedAt: string;
  zones: Zone[];
  /** The next starts, soonest first. Empty: nothing is scheduled. Left out: unknown. */
  nextRuns?: NextRun[];
  /** The last seven days, today last. Left out: unknown. */
  waterDays?: WaterDay[];
  /** All four, by slot. Left out: unknown. */
  schedules?: Schedule[];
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
  /** Names by zone number, all or none. An empty one goes back to the number. */
  renameZones(names: Record<number, string>): Promise<void>;
  /** Replaces a schedule. It resolves once the server has it, which passes it on to the controller. */
  saveSchedule(slot: number, plan: Plan): Promise<void>;
  /**
   * What a controller has to be told so that it becomes the one in this account. An account without one gets it now, with
   * this name and at this location. One without a location gets it too.
   */
  prepareSetup(name: string, locationId: string): Promise<ControllerSettings>;
  locations(): Promise<Location[]>;
  /** Names to choose from, in alphabetical order. */
  timeZones(): Promise<string[]>;
  /** Changes the one with this id, or adds a new one. Controllers there get a new time zone as soon as they can be reached. */
  saveLocation(input: LocationInput, id?: string): Promise<Location>;
  /** Refused with `location_in_use` while a controller is there. */
  deleteLocation(id: string): Promise<void>;
  moveController(to: Location): Promise<void>;
  /** The demo brings its own pretend controllers. */
  finder?: ControllerFinder;
}
