import { useState } from "react";
import { ApiError } from "../api/error";
import type { DashboardSource, Zone } from "../dashboard/source";
import { useOneAtATime } from "../signUp/useOneAtATime";

/** In characters, as in api/internal/domain/device/device.go. */
const MAX_LENGTH = 40;

const isTooLong = (name: string) => Array.from(name.trim()).length > MAX_LENGTH;
/** What the field shows: nothing for a zone that is only called by its number. */
const ownName = ({ number, name }: Zone) => (name === `Zone ${number}` ? "" : name);

/** What the page with all zone names does, on mobile and web. Later news don't disturb what is typed. */
export function useZoneNames(source: DashboardSource, zones: Zone[]) {
  const [before] = useState(() => new Map(zones.map((zone) => [zone.number, ownName(zone)])));
  const [names, setNames] = useState<ReadonlyMap<number, string>>(before);
  /** Numbers of zones whose name is refused. */
  const [wrong, setWrong] = useState<ReadonlySet<number>>(new Set());
  const [failure, setFailure] = useState<unknown>();
  const { busy, run } = useOneAtATime();

  const mark = (number: number, isWrong: boolean) =>
    setWrong((current) => {
      const next = new Set(current);
      if (isWrong) next.add(number);
      else next.delete(number);
      return next;
    });

  /** `saved`, or the number of the zone that needs attention. */
  function submit(): Promise<"saved" | number | undefined> {
    return run(async () => {
      setFailure(undefined);
      const refused = [...names].filter(([, name]) => isTooLong(name)).map(([number]) => number);
      setWrong(new Set(refused));
      if (refused[0] !== undefined) return refused[0];
      // Only what was changed here: someone else may have renamed the others meanwhile.
      const changed = [...names].filter(([number, name]) => name.trim() !== before.get(number));
      if (changed.length === 0) return "saved";
      try {
        await source.renameZones(Object.fromEntries(changed));
        return "saved";
      } catch (error) {
        const number = error instanceof ApiError && error.code === "invalid_zone_name" ? error.details.number : undefined;
        if (typeof number !== "number") {
          setFailure(error);
          return undefined;
        }
        mark(number, true);
        return number;
      }
    });
  }

  return {
    names,
    wrong,
    failure,
    busy,
    change(number: number, name: string) {
      setNames((current) => new Map(current).set(number, name));
      mark(number, false);
    },
    /** On leaving a field. */
    leave: (number: number) => mark(number, isTooLong(names.get(number) ?? "")),
    submit,
  };
}
