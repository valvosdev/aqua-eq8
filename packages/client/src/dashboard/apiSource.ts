import { ApiError } from "../api/error";
import { createLiveUpdates, toCommand, toDevice, toLocation, toSchedule, type Command, type Device } from "../realtime/liveUpdates";
import type { SessionManager } from "../session/manager";
import { hasPlans, samePlan } from "../schedules/plan";
import type { DashboardSnapshot, DashboardSource, Location } from "./source";

/** How often to ask for a command's result, in case live updates don't bring it. */
const ASK_MS = 2_000;
/** After this many failed questions in a row the server counts as unreachable. */
const MAX_FAILED = 3;
/** The API settles a command after 5 seconds and the master delay, which is a minute at most. */
const GIVE_UP_MS = 90_000;
/** How many results to remember. One can arrive before the answer that names the command. */
const REMEMBERED = 20;

interface Listener {
  onChange: (snapshot: DashboardSnapshot) => void;
  onError: (error: Error) => void;
}

/** The signed-in user's first controller, through the API. It is connected while someone listens. */
export function createApiSource({ request, open }: Pick<SessionManager, "request" | "open">): DashboardSource {
  /** Undefined: nothing has arrived yet. */
  let devices: Device[] | undefined;
  let isLive = false;
  let heardAt = 0;
  const listeners = new Set<Listener>();
  const settled = new Map<string, Command>();
  const waiting = new Map<string, () => void>();

  function snapshot(known: Device[]): DashboardSnapshot {
    const device = known[0];
    return {
      controllers: known.map((each) => ({ id: each.id, name: each.name, online: each.online, hasPlans: hasPlans(each) })),
      device: device
        ? {
            id: device.id, name: device.name, online: device.online, lastSeenAt: device.lastSeenAt,
            location: device.location, clockWaiting: device.clockWaiting,
          }
        : null,
      // The firmware says nothing when the master valve opens or closes. "Off" would be wrong while another zone runs.
      zones: device?.zones.map((zone) => (zone.isMaster ? { ...zone, state: "unknown" } : zone)) ?? [],
      activity: device ? device.activity : [],
      schedules: device ? device.schedules : [],
      nextRuns: device?.nextRuns,
      waterDays: device?.waterDays,
      live: isLive,
      updatedAt: new Date(heardAt).toISOString(),
    };
  }

  function publish() {
    if (!devices) return;
    const current = snapshot(devices);
    listeners.forEach((listener) => listener.onChange(current));
  }

  function remember(command: Command) {
    settled.set(command.id, command);
    if (settled.size > REMEMBERED) settled.delete(settled.keys().next().value!);
    waiting.get(command.id)?.();
  }

  const updates = createLiveUpdates({
    open,
    handlers: {
      onSnapshot(next) {
        devices = next;
        isLive = true;
        heardAt = Date.now();
        publish();
      },
      onDevice(device) {
        const known = devices ?? [];
        devices = known.some(({ id }) => id === device.id) ? known.map((each) => (each.id === device.id ? device : each)) : [...known, device];
        heardAt = Date.now();
        publish();
      },
      onCommand(command) {
        if (isSettled(command)) remember(command);
      },
      onLive(next, at) {
        if (isLive === next) return;
        isLive = next;
        heardAt = at;
        publish();
      },
      onFailure(error) {
        // Later failures only make the known state old, which `live` says.
        if (!devices) listeners.forEach((listener) => listener.onError(error instanceof Error ? error : new ApiError("unexpected")));
      },
    },
  });

  /** Waits for live updates to name the result, but not for long. */
  function news(id: string) {
    return new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve();
      };
      const timer = setTimeout(finish, ASK_MS);
      waiting.set(id, finish);
    });
  }

  async function result(command: Command): Promise<Command> {
    const begun = Date.now();
    let current = command;
    let failed = 0;
    while (!isSettled(current)) {
      if (!settled.has(command.id)) await news(command.id);
      const heard = settled.get(command.id);
      if (heard) return heard;
      try {
        current = toCommand(await request("GET", `/api/v1/commands/${command.id}`));
        failed = 0;
      } catch (error) {
        if (++failed >= MAX_FAILED || (error instanceof ApiError && error.code === "invalid_session")) throw error;
      }
      if (!isSettled(current) && Date.now() - begun > GIVE_UP_MS) throw new ApiError("device_no_answer");
    }
    if (!isLive) await reload();
    return current;
  }

  /** Reads the state once, when live updates can't bring it. */
  async function reload() {
    try {
      const body = await request<{ devices: unknown[] }>("GET", "/api/v1/devices");
      if (isLive) return; // they are back, and newer
      devices = body.devices.map(toDevice);
      heardAt = Date.now();
      publish();
    } catch {
      // The command has its result all the same, and what is shown is marked as old.
    }
  }

  async function command(path: string, body?: object) {
    const device = devices?.[0];
    if (!device) throw new ApiError("device_not_found", 404);
    const { status, reason, kind } = await result(toCommand(await request("POST", `/api/v1/devices/${device.id}${path}`, body)));
    // Whoever stopped a zone while it was starting wanted just that.
    if (status === "done" || (kind === "on" && reason === "superseded")) return;
    throw new ApiError(reason === "broker_unavailable" ? reason : "device_no_answer");
  }

  async function move(device: Device, locationId: string) {
    await request("PUT", `/api/v1/devices/${device.id}/location`, { location_id: locationId });
  }

  /** Shows a location at once. Live updates then bring whether the controller has its time zone. */
  function place(location: Location, isThere: (device: Device) => boolean) {
    devices = devices?.map((each) => {
      if (!isThere(each)) return each;
      return { ...each, location, clockWaiting: each.clockWaiting || each.location?.timeZone !== location.timeZone };
    });
    publish();
  }

  return {
    subscribe(onChange, onError) {
      const listener = { onChange, onError };
      listeners.add(listener);
      if (devices) onChange(snapshot(devices)); // old until the connection stands
      updates.start();
      return () => {
        listeners.delete(listener);
        // Not at once: the next screen may be about to listen.
        void Promise.resolve().then(() => listeners.size === 0 && updates.stop());
      };
    },
    startZone: (zone, seconds) => command(`/zones/${zone}/commands`, { action: "on", seconds }),
    stopZone: (zone) => command(`/zones/${zone}/commands`, { action: "off" }),
    stopAll: () => command("/stop"),
    async renameZones(names) {
      const device = devices?.[0];
      if (!device) throw new ApiError("device_not_found", 404);
      const zones = Object.entries(names).map(([number, name]) => ({ number: Number(number), name }));
      const { zones: renamed } = toDevice(await request("PATCH", `/api/v1/devices/${device.id}/zones`, { zones }));
      // Only the names: live updates may know a newer state.
      const nameOf = (number: number) => renamed.find((zone) => zone.number === number)?.name;
      devices = devices?.map((each) =>
        each.id === device.id ? { ...each, zones: each.zones.map((zone) => ({ ...zone, name: nameOf(zone.number) ?? zone.name })) } : each,
      );
      publish();
    },
    async prepareSetup(name, locationId) {
      let device = devices?.[0];
      if (!device) {
        try {
          device = toDevice(await request("POST", "/api/v1/devices", { name, location_id: locationId }));
        } catch (error) {
          // Added a moment ago, here or on another phone.
          if (!(error instanceof ApiError && error.code === "device_exists")) throw error;
          const body = await request<{ devices: unknown[] }>("GET", "/api/v1/devices");
          device = body.devices.map(toDevice)[0];
          if (!device) throw error;
        }
        const added = device;
        if (!devices?.some(({ id }) => id === added.id)) {
          devices = [...(devices ?? []), added];
          publish();
        }
      }
      if (!device.location) await move(device, locationId);
      return request("POST", `/api/v1/devices/${device.id}/setup`);
    },
    async locations() {
      return (await request<{ locations: unknown[] }>("GET", "/api/v1/locations")).locations.map(toLocation);
    },
    async timeZones() {
      return (await request<{ time_zones: string[] }>("GET", "/api/v1/time-zones")).time_zones;
    },
    async saveLocation({ name, address, timeZone }, id) {
      const body = { name, address, time_zone: timeZone };
      const saved = toLocation(await (id ? request("PUT", `/api/v1/locations/${id}`, body) : request("POST", "/api/v1/locations", body)));
      place(saved, ({ location }) => location?.id === saved.id);
      return saved;
    },
    deleteLocation: (id) => request("DELETE", `/api/v1/locations/${id}`),
    async moveController(to) {
      const device = devices?.[0];
      if (!device) throw new ApiError("device_not_found", 404);
      await move(device, to.id);
      place(to, ({ id }) => id === device.id);
    },
    async saveSchedule(slot, plan) {
      const device = devices?.[0];
      if (!device) throw new ApiError("device_not_found", 404);
      const saved = toSchedule(
        await request("PUT", `/api/v1/devices/${device.id}/schedules/${slot}`, {
          name: plan.name,
          is_active: plan.isActive,
          start_time: plan.startTime,
          days: plan.days,
          pause_seconds: plan.pauseSeconds,
          steps: plan.steps.map(({ zoneNumber, seconds }) => ({ zone_number: zoneNumber, seconds })),
        }),
      );
      // Live updates may have brought this already, or even that the controller has it.
      devices = devices?.map((each) => {
        const known = each.schedules?.find((schedule) => schedule.slot === slot);
        if (each.id !== device.id || !known || samePlan(known, saved)) return each;
        const { nextRuns: _old, ...rest } = each;
        return { ...rest, schedules: each.schedules?.map((schedule) => (schedule.slot === slot ? saved : schedule)) };
      });
      publish();
    },
  };
}

const isSettled = ({ status }: Command) => status === "done" || status === "failed";
