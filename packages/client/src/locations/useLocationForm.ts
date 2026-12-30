import { useState } from "react";
import { ApiError } from "../api/error";
import type { DashboardSource, Location, LocationInput } from "../dashboard/source";
import { useOneAtATime } from "../signUp/useOneAtATime";
import type { Places } from "./usePlaces";
import { ownTimeZone } from "./timeZones";

/** In characters, as in api/internal/domain/device/location.go. */
const MAX_NAME = 40;
const MAX_ADDRESS = 200;

export type LocationField = keyof LocationInput;

const FIELD_OF: Record<string, LocationField> = {
  invalid_location_name: "name", invalid_address: "address", invalid_time_zone: "timeZone",
};

export const isLocationName = (name: string) => name.trim() !== "" && Array.from(name.trim()).length <= MAX_NAME;

function check({ name, address, timeZone }: LocationInput): Partial<Record<LocationField, string>> {
  return {
    ...(!isLocationName(name) && { name: "invalid_location_name" }),
    ...(Array.from(address.trim()).length > MAX_ADDRESS && { address: "invalid_address" }),
    ...(!timeZone && { timeZone: "invalid_time_zone" }),
  };
}

/** What the page of one location does, on mobile and web. Without `location` it makes a new one. */
export function useLocationForm(source: DashboardSource, timeZones: Places["timeZones"], location?: Location) {
  const [values, setValues] = useState<LocationInput>(() => location ?? { name: "", address: "", timeZone: ownTimeZone(timeZones) });
  const [problems, setProblems] = useState<Partial<Record<LocationField, string>>>({});
  const [failure, setFailure] = useState<unknown>();
  const saving = useOneAtATime();
  const deleting = useOneAtATime();

  return {
    values,
    problems,
    failure,
    saving: saving.busy,
    deleting: deleting.busy,
    change(field: LocationField, value: string) {
      setValues((now) => ({ ...now, [field]: value }));
      setProblems((now) => ({ ...now, [field]: undefined }));
    },
    /** On leaving a field. */
    leave: (field: LocationField) => setProblems((now) => ({ ...now, [field]: check(values)[field] })),

    /** `saved`, or the field that needs attention. */
    submit: () =>
      saving.run(async (): Promise<"saved" | LocationField | undefined> => {
        setFailure(undefined);
        const wrong = check(values);
        setProblems(wrong);
        const first = (["name", "address", "timeZone"] as const).find((field) => wrong[field]);
        if (first) return first;
        try {
          await source.saveLocation({ name: values.name.trim(), address: values.address.trim(), timeZone: values.timeZone }, location?.id);
          return "saved";
        } catch (error) {
          const field = error instanceof ApiError ? FIELD_OF[error.code] : undefined;
          if (field) setProblems({ [field]: (error as ApiError).code });
          else setFailure(error);
          return field;
        }
      }),

    remove: () =>
      deleting.run(async (): Promise<"deleted" | undefined> => {
        setFailure(undefined);
        try {
          await source.deleteLocation(location!.id);
          return "deleted";
        } catch (error) {
          setFailure(error);
          return undefined;
        }
      }),
  };
}
