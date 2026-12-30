import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "../session/AuthContext";
import { createApiSource } from "./apiSource";
import { createDemoSource, type DemoMode } from "./demoSource";
import type { DashboardSnapshot, DashboardSource } from "./source";

interface Garden {
  source: DashboardSource;
  /** Undefined: the signed-in user's real garden. Only development builds offer a demo. */
  demo?: DemoMode;
  setDemo: (mode?: DemoMode) => void;
}

interface Latest {
  source: DashboardSource;
  snapshot?: DashboardSnapshot;
  error?: Error;
}

/** Of its own, because it changes often and few need it. */
const LatestContext = createContext<Latest | undefined>(undefined);
const GardenContext = createContext<Garden | undefined>(undefined);

/**
 * One garden for all signed-in screens, so that going from one to another neither loads it again nor loses the connection.
 * `visible`: nobody needs updates while the app is in the background.
 */
export function GardenProvider({ visible, children }: { visible: boolean; children: ReactNode }) {
  const { sessions } = useAuth();
  const [demo, setDemo] = useState<DemoMode>();
  const source = useMemo(() => (demo ? createDemoSource(demo) : createApiSource(sessions)), [demo, sessions]);
  // Listens itself: for the bar at the top, and because some screens don't.
  const [latest, setLatest] = useState<Latest>();
  useEffect(() => {
    if (!visible) return;
    return source.subscribe((snapshot) => setLatest({ source, snapshot }), (error) => setLatest({ source, error }));
  }, [source, visible]);
  const value = useMemo(() => ({ source, demo, setDemo }), [source, demo]);
  return (
    <GardenContext value={value}>
      <LatestContext value={latest?.source === source ? latest : undefined}>{children}</LatestContext>
    </GardenContext>
  );
}

export function useGarden(): Garden {
  const garden = useContext(GardenContext);
  if (!garden) throw new Error("useGarden needs a GardenProvider");
  return garden;
}

/** What the garden said last, for what is on every screen. Screens with a "Try again" use `useSnapshot`. */
export const useGardenSnapshot = (): { snapshot?: DashboardSnapshot; error?: Error } => useContext(LatestContext) ?? {};
