import { useCallback, useEffect, useState } from "react";
import type { DashboardSource, Location } from "../dashboard/source";

export interface Places {
  locations: Location[];
  /** All time zones to choose from. */
  timeZones: string[];
}

/** The account's locations. `visible`: they are read again whenever the app comes back to the front. */
export function usePlaces(source: DashboardSource, visible = true) {
  const [places, setPlaces] = useState<Places>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!visible) return;
    let gone = false;
    Promise.all([source.locations(), source.timeZones()]).then(
      ([locations, timeZones]) => {
        if (gone) return;
        setPlaces({ locations, timeZones });
        setError(undefined);
      },
      (reason) => !gone && setError(reason),
    );
    return () => void (gone = true);
  }, [source, visible, attempt]);
  const retry = useCallback(() => {
    setError(undefined);
    setAttempt((now) => now + 1);
  }, []);
  // Known places stay on screen when reading them again fails.
  return { places, error: places ? undefined : error, retry };
}
