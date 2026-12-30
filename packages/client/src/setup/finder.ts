import { ApiError } from "../api/error";

export interface WifiNetwork {
  name: string;
  /** In dBm: nearer to zero is stronger. */
  signal: number;
  isOpen: boolean;
}

/** What the server wants the controller to know. The app only passes it on. */
export type ControllerSettings = Record<string, unknown>;

/** An encrypted connection to one controller. */
export interface ControllerLink {
  /** What the controller itself receives. Works only with the right PIN. */
  networks(): Promise<WifiNetwork[]>;
  configure(settings: ControllerSettings): Promise<void>;
  /**
   * Resolves once the controller is in this Wi-Fi. Name and password go to the controller and nowhere else: never store,
   * log or put them in an error.
   */
  joinWifi(name: string, password: string): Promise<void>;
  close(): void;
}

/** Looks for controllers that wait to be set up. All its errors are ApiErrors with a text of their own. */
export interface ControllerFinder {
  /** Their names, after a few seconds. */
  search(): Promise<string[]>;
  connect(controller: string, pin: string): Promise<ControllerLink>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Two pretend controllers with the PIN 12345678. The Wi-Fi password "wrong" is wrong. */
export function createDemoFinder(onJoined: () => void): ControllerFinder {
  return {
    async search() {
      await sleep(800);
      return ["VALVOS_AQUA8_3F2A", "VALVOS_AQUA8_91C0"];
    },
    async connect(_controller, pin) {
      await sleep(400);
      if (pin !== "12345678") throw new ApiError("controller_pin_wrong");
      return {
        async networks() {
          await sleep(400);
          return [
            { name: "Garden shed", signal: -48, isOpen: false },
            { name: "Neighbours", signal: -71, isOpen: false },
            { name: "Cafe", signal: -80, isOpen: true },
          ];
        },
        configure: () => sleep(100).then(() => undefined),
        async joinWifi(_name, password) {
          await sleep(800);
          if (password === "wrong") throw new ApiError("wifi_password_wrong");
          onJoined();
        },
        close: () => undefined,
      };
    },
  };
}
