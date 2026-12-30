import { useState } from "react";
import type { DashboardSource, Location } from "../dashboard/source";
import { useOneAtATime } from "../signUp/useOneAtATime";

/** Says where the controller stands. */
export function useMove(source: DashboardSource) {
  const [failure, setFailure] = useState<unknown>();
  const { busy, run } = useOneAtATime();
  const move = (to: Location) =>
    run(async (): Promise<"moved" | undefined> => {
      setFailure(undefined);
      try {
        await source.moveController(to);
        return "moved";
      } catch (error) {
        setFailure(error);
        return undefined;
      }
    });
  return { move, busy, failure };
}
