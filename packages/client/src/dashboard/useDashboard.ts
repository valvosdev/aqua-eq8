import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { DashboardSnapshot, DashboardSource, Zone } from "./source";

/** What a zone shows. `starting` and `stopping`: a command is under way and the device hasn't answered. */
export type ZoneStatus = Zone["state"] | "starting" | "stopping";

export interface ZoneView extends Zone {
  status: ZoneStatus;
  /** Why the last command failed. */
  failure: unknown;
}

export interface ZoneChange {
  zone: string;
  status: ZoneStatus;
}

export const DURATIONS_MINUTES = [5, 10, 20, 30, 60] as const;
export const DEFAULT_DURATION_MINUTES = 10;

/**
 * What the dashboard does, on mobile and web. `onZoneChange` is for screen readers. `visible`: nobody needs updates while the
 * app is in the background.
 */
export function useDashboard(source: DashboardSource, onZoneChange: (changes: ZoneChange[]) => void, visible = true) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>();
  const [error, setError] = useState<Error>();
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<Record<number, "starting" | "stopping" | undefined>>({});
  const [failures, setFailures] = useState<Record<number, unknown>>({});
  const [all, setAll] = useState<{ busy: boolean; failure?: unknown }>({ busy: false });
  /** Zone numbers with a command under way; 0 is "stop all". The state alone changes too late for a fast double tap. */
  const running = useRef(new Set<number>());

  useEffect(() => {
    if (!visible) return;
    return source.subscribe((next) => {
      setSnapshot(next);
      setError(undefined);
    }, setError);
  }, [source, attempt, visible]);

  const retry = useCallback(() => {
    setError(undefined);
    setAttempt((current) => current + 1);
  }, []);

  async function command(zone: number, kind: "starting" | "stopping", work: () => Promise<void>) {
    if (running.current.has(zone)) return;
    running.current.add(zone);
    setPending((current) => ({ ...current, [zone]: kind }));
    setFailures((current) => ({ ...current, [zone]: undefined }));
    try {
      await work();
    } catch (failure) {
      setFailures((current) => ({ ...current, [zone]: failure }));
    } finally {
      running.current.delete(zone);
      setPending((current) => ({ ...current, [zone]: undefined }));
    }
  }

  /** Always sent, even if everything looks off: what we show may be old. */
  async function stopAll() {
    if (running.current.has(0)) return;
    running.current.add(0);
    setAll({ busy: true });
    try {
      await source.stopAll();
      setFailures({});
      setAll({ busy: false });
    } catch (failure) {
      setAll({ busy: false, failure });
    } finally {
      running.current.delete(0);
    }
  }

  const zones = (snapshot?.zones ?? []).map(
    (zone): ZoneView => ({
      ...zone,
      status: pending[zone.number] ?? (all.busy && (zone.state === "on" || zone.state === "waiting") ? "stopping" : zone.state),
      failure: failures[zone.number],
    }),
  );

  const said = useRef<Record<number, ZoneStatus>>({});
  const tell = useEffectEvent(() => {
    // The first look at a zone is no change.
    const changes = zones.filter((zone) => (said.current[zone.number] ?? zone.status) !== zone.status);
    said.current = Object.fromEntries(zones.map((zone) => [zone.number, zone.status]));
    if (changes.length > 0) onZoneChange(changes.map((zone) => ({ zone: zone.name, status: zone.status })));
  });
  const statuses = zones.map((zone) => zone.status).join();
  useEffect(() => tell(), [statuses]);

  const reachable = snapshot?.device?.online !== false;
  return {
    snapshot,
    /** What is shown is how it is now. Only then can a zone be started. */
    current: reachable && snapshot?.live === true,
    /** Stopping may be tried even when what is shown is old. */
    canStop: reachable,
    error,
    retry,
    zones,
    stoppingAll: all.busy,
    stopAllFailure: all.failure,
    start: (zone: number, minutes: number) => command(zone, "starting", () => source.startZone(zone, minutes * 60)),
    stop: (zone: number) => command(zone, "stopping", () => source.stopZone(zone)),
    stopAll,
  };
}
