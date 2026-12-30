import { NativeModules } from "react-native";
import { bluetoothFinder } from "./bluetoothFinder";

const mockDevice = { connect: jest.fn(), scanWifiList: jest.fn(), sendData: jest.fn(), provision: jest.fn(), disconnect: jest.fn() };
const mockManager = { searchESPDevices: jest.fn(), getBluetoothState: jest.fn() };
jest.mock("@orbital-systems/react-native-esp-idf-provisioning", () => ({
  ESP_BLUETOOTH_DISABLED_ERROR: "E_BLUETOOTH_DISABLED",
  ESP_DEVICE_DISCONNECTED_ERROR: "E_DEVICE_DISCONNECTED",
  ESPBluetoothState: { poweredOn: "poweredOn", poweredOff: "poweredOff", unauthorized: "unauthorized", unsupported: "unsupported" },
  ESPSecurity: { secure2: 2 }, ESPTransport: { ble: "ble" }, ESPWifiAuthMode: { open: 0 },
  ESPDevice: jest.fn(() => mockDevice),
  get ESPProvisionManager() { return mockManager; },
}));

const lost = Object.assign(new Error("Device disconnected."), { code: "E_DEVICE_DISCONNECTED" });
beforeEach(() => {
  jest.resetAllMocks();
  jest.requireMock("@orbital-systems/react-native-esp-idf-provisioning").ESPDevice.mockImplementation(() => mockDevice);
  NativeModules.EspIdfProvisioning = {};
  mockManager.getBluetoothState.mockResolvedValue("poweredOn");
  mockDevice.connect.mockResolvedValue(undefined);
});

test("says what keeps Bluetooth from working", async () => {
  mockManager.getBluetoothState.mockResolvedValue("poweredOff");
  await expect(bluetoothFinder.search()).rejects.toMatchObject({ code: "bluetooth_off" });
  mockManager.getBluetoothState.mockResolvedValue("unauthorized");
  await expect(bluetoothFinder.search()).rejects.toMatchObject({ code: "bluetooth_denied" });
  delete NativeModules.EspIdfProvisioning;
  await expect(bluetoothFinder.search()).rejects.toMatchObject({ code: "setup_needs_app" });
});

test("searches a second time before giving up", async () => {
  mockManager.searchESPDevices.mockRejectedValueOnce(new Error("No bluetooth device found with given prefix"));
  mockManager.searchESPDevices.mockResolvedValueOnce([{ name: "VALVOS_AQUA8_B" }, { name: "VALVOS_AQUA8_A" }]);
  await expect(bluetoothFinder.search()).resolves.toEqual(["VALVOS_AQUA8_A", "VALVOS_AQUA8_B"]);
  expect(mockManager.searchESPDevices).toHaveBeenCalledWith("VALVOS_AQUA8_", "ble", 2);
});

test("connects with the firmware's user name, and passes the settings on unchanged", async () => {
  mockDevice.scanWifiList.mockResolvedValue([{ ssid: "Home", rssi: -50, auth: 3 }, { ssid: "Cafe", rssi: -70, auth: 0 }]);
  mockDevice.sendData.mockResolvedValue('{"status":"config_applied"}');
  const link = await bluetoothFinder.connect("VALVOS_AQUA8_A", "12345678");
  expect(mockDevice.connect).toHaveBeenCalledWith("12345678", null, "valvos");
  await expect(link.networks()).resolves.toEqual([{ name: "Home", signal: -50, isOpen: false }, { name: "Cafe", signal: -70, isOpen: true }]);
  await link.configure({ tenant_id: "T", master_ch: 2 });
  expect(mockDevice.sendData).toHaveBeenCalledWith("custom-config", '{"tenant_id":"T","master_ch":2}');
  mockDevice.sendData.mockResolvedValue("");
  await expect(link.configure({})).rejects.toMatchObject({ code: "setup_failed" });
});

test("tells a wrong PIN from a lost connection, on both phones", async () => {
  mockDevice.connect.mockRejectedValueOnce(new Error("Failed to initialise session with the device")); // iOS
  await expect(bluetoothFinder.connect("A", "1")).rejects.toMatchObject({ code: "controller_pin_wrong" });
  mockDevice.connect.mockRejectedValueOnce(new Error("Failed to connect with BLE device"));
  await expect(bluetoothFinder.connect("A", "1")).rejects.toMatchObject({ code: "controller_lost" });
  expect(mockDevice.disconnect).toHaveBeenCalledTimes(2); // or it could not be found again
  const link = await bluetoothFinder.connect("A", "1");
  mockDevice.scanWifiList.mockRejectedValueOnce(new Error("Failed to create session.")); // Android
  await expect(link.networks()).rejects.toMatchObject({ code: "controller_pin_wrong" });
  mockDevice.scanWifiList.mockRejectedValueOnce(lost);
  await expect(link.networks()).rejects.toMatchObject({ code: "controller_lost" });
});

test("explains why the Wi-Fi didn't work, without repeating what was typed", async () => {
  const link = await bluetoothFinder.connect("A", "1");
  for (const [error, code] of [
    [new Error("Wi-Fi status: authentication error"), "wifi_password_wrong"],
    [new Error("AUTH_FAILED"), "wifi_password_wrong"],
    [new Error("Wi-Fi status: network not found"), "wifi_not_found"],
    [new Error("NETWORK_NOT_FOUND"), "wifi_not_found"],
    [new Error("Home s3cret"), "wifi_failed"],
    [lost, "controller_lost"],
  ] as const) {
    mockDevice.provision.mockRejectedValueOnce(error);
    const thrown: unknown = await link.joinWifi("Home", "s3cret").catch((e: unknown) => e);
    expect(thrown).toMatchObject({ code });
    expect(`${String(thrown)} ${JSON.stringify(thrown)}`).not.toMatch(/Home|s3cret/);
  }
});
