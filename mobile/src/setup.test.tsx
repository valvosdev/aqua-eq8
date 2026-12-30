import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";

jest.mock("expo/fetch", () => ({ fetch: jest.fn().mockRejectedValue(new TypeError("no network")) }));

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
};
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const slow = { timeout: 6_000 }; // the demo's own delays

/** Everything that left the screen for storage, the network or a log. */
const left: unknown[] = [];
beforeEach(async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  left.length = 0;
  globalThis.fetch = jest.fn(async (...call: unknown[]) => {
    left.push(call);
    return new Response(JSON.stringify(session));
  }) as unknown as typeof fetch;
  const save = SecureStore.setItemAsync;
  jest.spyOn(SecureStore, "setItemAsync").mockImplementation((...call) => {
    left.push(call);
    return save(...call);
  });
  for (const level of ["log", "info", "warn", "error", "debug"] as const)
    jest.spyOn(console, level).mockImplementation((...line) => void left.push(line));
});
afterEach(() => jest.restoreAllMocks());

async function open(mode: string) {
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByRole("header", { name: "Home" });
  await press(mode);
}

test("adds a controller, with a wrong PIN and a wrong Wi-Fi password on the way", async () => {
  await open("No controller");
  await fireEvent.press(await screen.findByRole("button", { name: "Add a controller" }));
  // The first location comes with the first controller. The time zone is the phone's.
  expect((await screen.findByLabelText("Name of the controller", undefined, slow)).props.value).toBe("Garden");
  await type("Name of the controller", "Home garden");
  expect(screen.getByLabelText("Name of the location").props.value).toBe("Home");
  await type("Name of the location", " ");
  await press("Continue");
  expect(screen.getByText("Enter a name, up to 40 characters.")).toBeTruthy();
  await type("Name of the location", "Cottage");
  await fireEvent.press(screen.getByRole("button", { name: /^Time zone: / }));
  await type("Search time zones", "new york");
  await press("America/New York");
  expect(screen.queryByLabelText("Search time zones")).toBeNull();
  expect(screen.getByRole("button", { name: "Time zone: America/New York" })).toBeTruthy();
  await press("Continue");
  await fireEvent.press(await screen.findByRole("button", { name: "Search for controllers" }, slow));
  await fireEvent.press(await screen.findByRole("button", { name: "VALVOS_AQUA8_91C0" }, slow));

  await press("Connect");
  expect(screen.getByText("Enter the PIN.")).toBeTruthy();
  await type("PIN", "1234");
  await press("Connect");
  await screen.findByText("The controller didn't accept this PIN. Check it and try again.", undefined, slow);
  await type("PIN", "12345678");
  await press("Connect");

  await screen.findByText("Choose your Wi-Fi", undefined, slow);
  expect(screen.getByText(/The app doesn't store them/)).toBeTruthy();
  await press("Garden shed");
  await press("Connect to Wi-Fi");
  expect(screen.getByText("Enter the Wi-Fi password.")).toBeTruthy();
  for (const label of ["Wi-Fi name", "Wi-Fi password"])
    expect(screen.getByLabelText(label).props).toMatchObject({
      autoComplete: "off", textContentType: "oneTimeCode", importantForAutofill: "noExcludeDescendants", autoCorrect: false, spellCheck: false,
    });
  await type("Wi-Fi password", "wrong");
  await fireEvent(screen.getByLabelText("Wi-Fi password"), "submitEditing"); // the keyboard's own button
  await screen.findByText("The controller couldn't sign in to the Wi-Fi. Check the password.", undefined, slow);
  await type("Wi-Fi password", "s3cret-lawn");
  await press("Connect to Wi-Fi");

  await screen.findByText("Almost there", undefined, slow);
  await fireEvent.press(await screen.findByRole("button", { name: "Show my garden" }, slow));
  await waitFor(() => expect(screen.getByRole("header", { name: "Home garden" })).toBeTruthy(), slow);
  expect(await screen.findByText("At Cottage", undefined, slow)).toBeTruthy();

  const all = JSON.stringify(left);
  expect(all).toContain("R1"); // the check below does see what is stored
  expect(all).not.toContain("s3cret-lawn");
  expect(all).not.toContain("Garden shed");
}, 30_000);

test("sets up the same controller again, and doesn't ask for a name", async () => {
  await open("Normal");
  await fireEvent.press(screen.getByRole("tab", { name: "Garden" }));
  await fireEvent.press(await screen.findByRole("button", { name: "Set up again" }, slow));
  await screen.findByText(/Zone names and schedules stay/, undefined, slow);
  await press("Search for controllers");
  await fireEvent.press(await screen.findByRole("button", { name: "VALVOS_AQUA8_3F2A" }, slow));
  expect(screen.queryByLabelText("Name of the controller")).toBeNull();
}, 20_000);
