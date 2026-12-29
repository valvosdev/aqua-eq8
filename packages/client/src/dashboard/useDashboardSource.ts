import { useMemo } from "react";
import { useAuth } from "../session/AuthContext";
import { createApiSource } from "./apiSource";
import { createDemoSource, type DemoMode } from "./demoSource";
import type { DashboardSource } from "./source";

/** The signed-in user's garden, or a demo of it. */
export function useDashboardSource(demo?: DemoMode): DashboardSource {
  const { sessions } = useAuth();
  return useMemo(() => (demo ? createDemoSource(demo) : createApiSource(sessions)), [demo, sessions]);
}
