import { useCallback, useRef, useState } from "react";

/** Runs one call at a time: a second tap while the first is under way does nothing. */
export function useOneAtATime() {
  const running = useRef(false); // the state alone changes too late for a fast double tap
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    try {
      return await work();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
