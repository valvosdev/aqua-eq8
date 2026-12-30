import { ApiError, type ControllerFinder, type ControllerLink } from "@aqua-eq8/client";
import {
  ESP_BLUETOOTH_DISABLED_ERROR, ESP_DEVICE_DISCONNECTED_ERROR, ESPBluetoothState, ESPDevice, ESPProvisionManager, ESPSecurity,
  ESPTransport, ESPWifiAuthMode,
} from "@orbital-systems/react-native-esp-idf-provisioning";
import { NativeModules, PermissionsAndroid, Platform } from "react-native";

// As in firmware/main/firmware.c. The user name isn't Espressif's usual one, and a wrong one looks like a wrong PIN.
const PREFIX = "VALVOS_AQUA8_";
const USER_NAME = "valvos";
const ENDPOINT = "custom-config";
/** One search takes 5 or 6 seconds, and can miss a controller. */
const SEARCHES = 2;

/** Talks to real controllers over Bluetooth, encrypted with the PIN (Espressif's provisioning, security 2). */
export const bluetoothFinder: ControllerFinder = {
  async search() {
    await makeReady();
    for (let i = 0; i < SEARCHES; i++) {
      const found = await searchOnce();
      if (found.length > 0) return found;
    }
    return [];
  },

  async connect(controller, pin) {
    await makeReady();
    const device = new ESPDevice({ name: controller, transport: ESPTransport.ble, security: ESPSecurity.secure2 });
    try {
      await device.connect(pin, null, USER_NAME);
    } catch (error) {
      device.disconnect();
      throw new ApiError(isRefused(error) ? "controller_pin_wrong" : "controller_lost");
    }
    return link(device);
  },
};

// The library's own messages stay here: screens know only our codes, and nothing the user typed can slip into an error.
function link(device: ESPDevice): ControllerLink {
  return {
    async networks() {
      try {
        const list = await device.scanWifiList();
        return list.map(({ ssid, rssi, auth }) => ({ name: ssid, signal: rssi, isOpen: auth === ESPWifiAuthMode.open }));
      } catch (error) {
        // Android opens the encrypted session only now, so this is where it learns about a wrong PIN.
        throw new ApiError(isRefused(error) ? "controller_pin_wrong" : isLost(error) ? "controller_lost" : "setup_failed");
      }
    },
    async configure(settings) {
      try {
        const answer: unknown = JSON.parse(await device.sendData(ENDPOINT, JSON.stringify(settings)));
        if ((answer as { status?: unknown }).status !== "config_applied") throw new Error("not applied");
      } catch (error) {
        throw new ApiError(isLost(error) ? "controller_lost" : "setup_failed");
      }
    },
    async joinWifi(name, password) {
      try {
        await device.provision(name, password);
      } catch (error) {
        const text = messageOf(error);
        throw new ApiError(
          isLost(error) ? "controller_lost" : /auth/i.test(text) ? "wifi_password_wrong" : /not.?found/i.test(text) ? "wifi_not_found" : "wifi_failed",
        );
      }
    },
    close: () => device.disconnect(),
  };
}

async function searchOnce(): Promise<string[]> {
  try {
    const devices = await ESPProvisionManager.searchESPDevices(PREFIX, ESPTransport.ble, ESPSecurity.secure2);
    return devices.map(({ name }) => name).sort();
  } catch (error) {
    if (codeOf(error) === ESP_BLUETOOTH_DISABLED_ERROR) throw new ApiError("bluetooth_off");
    if (/permission/i.test(messageOf(error))) throw new ApiError("bluetooth_denied");
    return []; // iOS says it this way when there is none
  }
}

/** Asks for permission if needed, and explains what is missing. */
async function makeReady() {
  if (!NativeModules.EspIdfProvisioning) throw new ApiError("setup_needs_app"); // Expo Go
  if (Platform.OS === "android") {
    const { BLUETOOTH_SCAN, BLUETOOTH_CONNECT, ACCESS_FINE_LOCATION } = PermissionsAndroid.PERMISSIONS;
    // Before Android 12 a Bluetooth search counted as finding out where the phone is.
    const needed = Number(Platform.Version) >= 31 ? [BLUETOOTH_SCAN, BLUETOOTH_CONNECT] : [ACCESS_FINE_LOCATION];
    const answers = await PermissionsAndroid.requestMultiple(needed);
    if (needed.some((each) => answers[each] !== PermissionsAndroid.RESULTS.GRANTED)) throw new ApiError("bluetooth_denied");
  }
  const state = await ESPProvisionManager.getBluetoothState();
  if (state === ESPBluetoothState.poweredOff) throw new ApiError("bluetooth_off");
  if (state === ESPBluetoothState.unauthorized) throw new ApiError("bluetooth_denied");
  if (state === ESPBluetoothState.unsupported) throw new ApiError("bluetooth_unsupported");
}

const codeOf = (error: unknown) => (error as { code?: unknown } | undefined)?.code;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "");
const isLost = (error: unknown) => codeOf(error) === ESP_DEVICE_DISCONNECTED_ERROR;
/** The encrypted session could not be made: a wrong PIN, on iOS and on Android. */
const isRefused = (error: unknown) => !isLost(error) && /session/i.test(messageOf(error));
