import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "../session/AuthContext";
import { createApiSource } from "./apiSource";
import { createDemoSource, type DemoMode } from "./demoSource";
import type { DashboardSource } from "./source";

interface Garden {
  source: DashboardSource;
  /** Undefined: the signed-in user's real garden. Only development builds offer a demo. */
  demo?: DemoMode;
  setDemo: (mode?: DemoMode) => void;
}

const GardenContext = createContext<Garden | undefined>(undefined);

/** One garden for all signed-in screens, so that going from one to another neither loads it again nor loses the connection. */
export function GardenProvider({ children }: { children: ReactNode }) {
  const { sessions } = useAuth();
  const [demo, setDemo] = useState<DemoMode>();
  const source = useMemo(() => (demo ? createDemoSource(demo) : createApiSource(sessions)), [demo, sessions]);
  const value = useMemo(() => ({ source, demo, setDemo }), [source, demo]);
  return <GardenContext value={value}>{children}</GardenContext>;
}

export function useGarden(): Garden {
  const garden = useContext(GardenContext);
  if (!garden) throw new Error("useGarden needs a GardenProvider");
  return garden;
}
