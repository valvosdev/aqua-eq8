import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";
import { Alert } from "react-native";

jest.mock("expo/fetch", () => ({ fetch: jest.fn().mockRejectedValue(new TypeError("no network")) }));

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
};
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const tab = (name: string) => fireEvent.press(screen.getByRole("tab", { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const slow = { timeout: 5_000 }; // the demo's own delays

beforeEach(async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(session))) as unknown as typeof fetch;
});

async function open() {
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByRole("header", { name: "Home" });
  await press("Normal");
  await screen.findByText("1/1 online");
  await tab("Schedule");
  await screen.findByText("Morning lawns");
}

test("sets up a schedule, which the controller then confirms", async () => {
  await open();
  expect(screen.getAllByText("Not set up")).toHaveLength(2);
  await press("Set up schedule 3");
  await screen.findByRole("button", { name: "Save schedule" });
  await press("Save schedule");
  for (const problem of ["Give the schedule a name.", "Enter a start time.", "Add at least one zone."]) expect(screen.getByText(problem)).toBeTruthy();

  await type("Name", "Roses");
  await type("Start time", "2130");
  await fireEvent(screen.getByLabelText("Start time"), "blur");
  expect(screen.getByLabelText("Start time").props.value).toBe("21:30");
  await fireEvent.press(screen.getByRole("checkbox", { name: "Sunday" }));
  expect(screen.queryByRole("button", { name: "Add Master valve" })).toBeNull();
  await press("Add Roses");
  await press("Add Herbs");
  await type("Minutes for Roses", "61");
  await press("Save schedule");
  expect(screen.getByText("Enter whole minutes, from 1 to 60.")).toBeTruthy();
  await type("Minutes for Roses", "25");
  await press("Move Herbs up");
  await press("Save schedule");

  expect(await screen.findByText("Herbs 10 min, Roses 25 min", undefined, slow)).toBeTruthy();
  expect(screen.getByText("Waiting for the controller")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Waiting for the controller")).toBeNull(), slow);
}, 20_000);

test("switches one on, and clears another after asking", async () => {
  await open();
  const toggle = () => screen.getByRole("switch", { name: "Vegetables on or off" });
  expect(toggle().props.value).toBe(false);
  await fireEvent(toggle(), "valueChange", true);
  await waitFor(() => expect(toggle().props.value).toBe(true), slow);

  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  await press("Change Morning lawns");
  await screen.findByRole("button", { name: "Clear schedule" });
  await press("Clear schedule");
  const [title, , buttons] = alert.mock.calls[0]!;
  expect(title).toBe("Clear “Morning lawns”?");
  await buttons!.find(({ style }) => style === "destructive")!.onPress!();
  await waitFor(() => expect(screen.getAllByText("Not set up")).toHaveLength(3), slow);
}, 20_000);

test("renames zones, and an empty name goes back to the number", async () => {
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByRole("header", { name: "Home" });
  await press("Normal");
  await screen.findByText("1/1 online");
  await tab("Garden");
  await fireEvent.press(await screen.findByRole("button", { name: "Rename zones" }, slow));
  await screen.findByLabelText("Zone 3", undefined, slow);
  expect(screen.getByLabelText("Zone 3").props.value).toBe("Roses");
  await type("Zone 3", "x".repeat(41));
  await press("Save names");
  expect(screen.getByText("Use at most 40 characters.")).toBeTruthy();
  await type("Zone 3", "Tulips");
  await type("Zone 4", "");
  await press("Save names");
  expect(await screen.findByRole("button", { name: "Rename zones" }, slow)).toBeTruthy();
  await tab("Home");
  expect(await screen.findByRole("button", { name: "Start Tulips" }, slow)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Start Zone 4" })).toBeTruthy();
}, 15_000);
