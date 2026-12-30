import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/error";
import type { DashboardSnapshot, DashboardSource } from "../dashboard/source";
import { ownTimeZone } from "../locations/timeZones";
import { isLocationName } from "../locations/useLocationForm";
import type { Places } from "../locations/usePlaces";
import { useOneAtATime } from "../signUp/useOneAtATime";
import type { ControllerFinder, ControllerLink, WifiNetwork } from "./finder";

/** How long a controller may take from being in the Wi-Fi to its first report. It fetches the time first. */
const SILENT_MS = 120_000;
/** In characters, as in api/internal/domain/device/device.go. */
const MAX_NAME = 40;
/** What fits in the Wi-Fi standard, in bytes. */
const MAX_WIFI_NAME = 32;

/** `place`: how the controller is called and where it stands. `silent`: the controller is in the Wi-Fi, but the server hasn't heard from it. */
export type SetupStep = "place" | "find" | "pin" | "wifi" | "waiting" | "silent" | "done";
export type SetupField = "name" | "location" | "locationName" | "timeZone" | "pin" | "wifiName" | "wifiPassword";

const EMPTY = { pin: "", wifiName: "", wifiPassword: "" };

/**
 * Connects a controller to the Wi-Fi and to this account, step by step. `device` is what the dashboard knows about the
 * account's controller: null if there is none yet. `defaults` are names to begin with.
 *
 * The Wi-Fi name and password exist only in this state. They must not go anywhere but to the controller.
 */
export function useControllerSetup(
  source: DashboardSource, finder: ControllerFinder, device: DashboardSnapshot["device"], places: Places, defaults: { name: string; location: string },
) {
  const { locations, timeZones } = places;
  const [step, setStep] = useState<SetupStep>(device?.location ? "find" : "place");
  /** Undefined: nobody has searched yet. */
  const [found, setFound] = useState<string[]>();
  const [controller, setController] = useState("");
  const [networks, setNetworks] = useState<WifiNetwork[]>([]);
  const [values, setValues] = useState(() => ({
    ...EMPTY,
    name: defaults.name,
    /** An id. Empty: a new one with the next two values. */
    location: device?.location?.id ?? locations[0]?.id ?? "",
    locationName: defaults.location,
    timeZone: ownTimeZone(timeZones),
  }));
  const [problems, setProblems] = useState<Partial<Record<SetupField, string>>>({});
  const [failure, setFailure] = useState<unknown>();
  const { busy, run } = useOneAtATime();
  const link = useRef<ControllerLink>(undefined);
  const gone = useRef(false);
  /** The controller's last report before it joined the Wi-Fi. */
  const [before, setBefore] = useState<string | null>(null);
  const lastSeenAt = device?.lastSeenAt ?? null;

  const hangUp = useCallback(() => {
    link.current?.close();
    link.current = undefined;
  }, []);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      hangUp();
    };
  }, [hangUp]);

  const reported = lastSeenAt !== null && lastSeenAt !== before;
  useEffect(() => {
    if (step !== "waiting") return;
    const timer = setTimeout(() => setStep("silent"), SILENT_MS);
    return () => clearTimeout(timer);
  }, [step]);
  // Also after giving up: a slow controller is still a connected one.
  const current: SetupStep = (step === "waiting" || step === "silent") && reported ? "done" : step;

  const code = (error: unknown) => (error instanceof ApiError ? error.code : undefined);
  /** Shows what went wrong, and goes back to searching when the controller is out of reach. */
  function fail(error: unknown) {
    if (code(error) === "controller_lost") {
      hangUp();
      setStep("find");
      setFound(undefined);
    }
    setFailure(error);
  }
  const attempt = (work: () => Promise<void>) =>
    run(async () => {
      setFailure(undefined);
      try {
        await work();
      } catch (error) {
        if (!gone.current) fail(error);
      }
    });

  function choose(name: string) {
    setController(name);
    setFailure(undefined);
    setProblems({});
    setStep("pin");
  }

  return {
    step: current,
    found,
    controller,
    networks,
    values,
    problems,
    failure,
    busy,
    /** The account has none yet, so this one needs a name. */
    isNew: device === null,

    change(field: SetupField, value: string) {
      setValues((now) => ({ ...now, [field]: value }));
      setProblems((now) => ({ ...now, [field]: undefined }));
    },
    choose,

    submitPlace() {
      const isNewPlace = values.location === "";
      const wrong: typeof problems = {};
      if (device === null && (!values.name.trim() || Array.from(values.name.trim()).length > MAX_NAME)) wrong.name = "invalid_device_name";
      if (isNewPlace && !isLocationName(values.locationName)) wrong.locationName = "invalid_location_name";
      if (isNewPlace && !values.timeZone) wrong.timeZone = "invalid_time_zone";
      setProblems(wrong);
      if (Object.keys(wrong).length === 0) setStep("find");
    },

    search: () =>
      attempt(async () => {
        setFound(undefined);
        const names = await finder.search();
        if (gone.current) return;
        setFound(names);
        if (names.length === 1) choose(names[0]!);
        if (names.length === 0) throw new ApiError("controller_not_found");
      }),

    /** Back to choosing a controller. */
    restart() {
      hangUp();
      setFailure(undefined);
      setProblems({});
      setFound(undefined);
      setValues((now) => ({ ...now, ...EMPTY }));
      setStep("find");
    },

    submitPin: () =>
      attempt(async () => {
        if (!values.pin.trim()) return setProblems({ pin: "controller_pin_missing" });
        setProblems({});
        let opened: ControllerLink | undefined;
        try {
          opened = await finder.connect(controller, values.pin.trim());
          // This proves the PIN. Only then does the server hear about a new location or controller.
          const received = await opened.networks();
          let { location } = values;
          if (!location) {
            location = (await source.saveLocation({ name: values.locationName.trim(), address: "", timeZone: values.timeZone })).id;
            setValues((now) => ({ ...now, location })); // so that another try doesn't add it twice
          }
          await opened.configure(await source.prepareSetup(values.name.trim(), location));
          if (gone.current) return opened.close();
          link.current = opened;
          setNetworks(strongest(received));
          setStep("wifi");
        } catch (error) {
          opened?.close(); // it can only be found again once nobody is connected
          if (code(error) !== "controller_pin_wrong") throw error;
          setProblems({ pin: "controller_pin_wrong" });
        }
      }),

    searchNetworks: () =>
      attempt(async () => {
        const received = await link.current?.networks();
        if (received) setNetworks(strongest(received));
      }),

    submitWifi: () =>
      attempt(async () => {
        const { wifiName, wifiPassword } = values;
        const isOpen = networks.find(({ name }) => name === wifiName)?.isOpen;
        const wrong: typeof problems = {};
        if (!wifiName || new TextEncoder().encode(wifiName).length > MAX_WIFI_NAME) wrong.wifiName = "wifi_name_invalid";
        if (!wifiPassword && isOpen === false) wrong.wifiPassword = "wifi_password_missing";
        setProblems(wrong);
        if (wrong.wifiName || wrong.wifiPassword || !link.current) return;
        setBefore(lastSeenAt);
        try {
          await link.current.joinWifi(wifiName, wifiPassword);
        } catch (error) {
          const field = code(error) === "wifi_password_wrong" ? "wifiPassword" : code(error) === "wifi_not_found" ? "wifiName" : undefined;
          if (!field) throw error;
          return setProblems({ [field]: code(error) });
        }
        hangUp();
        setValues((now) => ({ ...now, ...EMPTY })); // not needed any more, so not kept
        setNetworks([]);
        setStep("waiting");
      }),
  };
}

/** Each name once, as several access points can share it. */
function strongest(networks: WifiNetwork[]): WifiNetwork[] {
  const sorted = networks.filter(({ name }) => name).sort((a, b) => b.signal - a.signal);
  return sorted.filter(({ name }, i) => sorted.findIndex((other) => other.name === name) === i);
}
