import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";
import { AccessibilityInfo } from "react-native";

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
};
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.press(button(name));
const slow = { timeout: 7_000 }; // the demo's own delays: fake timers make these tests hang

beforeAll(async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(session))) as unknown as typeof fetch;
});

async function open(mode?: string) {
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByText("Your garden");
  if (mode) await press(mode);
}

test("at a glance, then a zone starts and everything stops", async () => {
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
  await open();
  expect(screen.getAllByTestId("placeholder", { includeHiddenElements: true })).toHaveLength(8);
  expect(await screen.findByText("Home garden")).toBeTruthy();
  expect(screen.getByText("Demo data")).toBeTruthy();
  expect(screen.getByText("Online")).toBeTruthy();
  expect(screen.getAllByText("Off")).toHaveLength(8);
  expect(screen.getByText(/^Tomorrow, /)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Start Master valve" })).toBeNull();

  await press("Start Roses");
  expect(screen.getByRole("radio", { name: "10 min" })).toBeChecked();
  await fireEvent.press(screen.getByRole("radio", { name: "20 min" }));
  await press("Start watering");
  expect(await screen.findByText("Starting…")).toBeTruthy();
  expect(await screen.findByText("Opening master valve")).toBeTruthy();
  expect(await screen.findByText(/^(20:00|19:5\d) left$/, undefined, slow)).toBeTruthy();
  expect(said).toHaveBeenCalledWith("Roses: On");
  await press("Stop all");
  await waitFor(() => expect(screen.getAllByText("Off")).toHaveLength(8));
}, 15_000);

test("no answer: back to the last known state", async () => {
  await open("No answer");
  await fireEvent.press(await screen.findByRole("button", { name: "Stop Front lawn" }));
  expect(screen.getByText("Stopping…")).toBeTruthy();
  expect(await screen.findByText("The controller didn't answer. Try again.", undefined, slow)).toBeTruthy();
  expect(button("Stop Front lawn")).toBeEnabled();
}, 15_000);

test("offline: last known states and no controls", async () => {
  await open("Offline");
  expect(await screen.findByText(/^Last seen: /)).toBeTruthy();
  expect(screen.getAllByText("On (last known)")).toHaveLength(2); // and the master
  expect(button("Start Roses")).toBeDisabled();
  expect(button("Stop all")).toBeDisabled();
});

test("empty and error", async () => {
  await open("No controller");
  expect(await screen.findByText("No controller yet")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Stop all" })).toBeNull();
  await press("Error");
  expect(await screen.findByText("Can't load your garden")).toBeTruthy();
  await press("Try again");
  await waitFor(() => expect(screen.queryByText("Can't load your garden")).toBeNull());
  expect(await screen.findByText("Can't load your garden")).toBeTruthy();
});
