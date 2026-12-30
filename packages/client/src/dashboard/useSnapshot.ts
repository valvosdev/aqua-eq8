import { useCallback, useEffect, useState } from "react";
import type { DashboardSnapshot, DashboardSource } from "./source";

/** What the source says now. `visible`: nobody needs updates while the app is in the background. */
export function useSnapshot(source: DashboardSource, visible = true) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>();
  const [error, setError] = useState<Error>();
  const [attempt, setAttempt] = useState(0);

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

  return { snapshot, error, retry };
}
