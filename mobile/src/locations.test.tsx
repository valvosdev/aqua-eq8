import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";
import { Alert } from "react-native";

jest.mock("expo/fetch", () => ({ fetch: jest.fn().mockRejectedValue(new TypeError("no network")) }));

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
};
const slow = { timeout: 6_000 }; // the demo's own delays
const press = async (name: string) => fireEvent.press(await screen.findByRole("button", { name }, slow));

beforeEach(async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(session))) as unknown as typeof fetch;
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByRole("header", { name: "Home" });
  await press("Normal");
  await fireEvent.press(screen.getByRole("tab", { name: "Garden" }));
});
afterEach(() => jest.restoreAllMocks());

test("adds a location, moves the controller there, and deletes the empty one", async () => {
  expect(await screen.findByText("At Home", undefined, slow)).toBeTruthy();
  await press("Add a location");
  await fireEvent.changeText(await screen.findByLabelText("Name", undefined, slow), "Allotment");
  await fireEvent.press(screen.getByRole("button", { name: /^Time zone: / }));
  expect(screen.getByRole("button", { name: "UTC" })).toBeTruthy(); // the whole list, before any search
  await fireEvent.changeText(screen.getByLabelText("Search time zones"), "atlantis");
  expect(screen.getByText("No match. Try the nearest big city.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Search time zones"), "tokyo");
  await press("Asia/Tokyo");
  await press("Save location");
  expect(await screen.findByRole("header", { name: "Allotment" }, slow)).toBeTruthy();

  await press("Move to another location");
  await press("Choose Allotment");
  expect(await screen.findByText("At Allotment", undefined, slow)).toBeTruthy();

  const alert = jest.spyOn(Alert, "alert").mockImplementation((_title, _body, buttons) => buttons?.[1]?.onPress?.());
  await press("Change Allotment");
  await press("Delete location");
  expect(alert.mock.calls[0]![0]).toBe("Delete “Allotment”?");
  expect(await screen.findByText(/There is a controller at this location/, undefined, slow)).toBeTruthy();
  await press("Back");
  await press("Change Cabin");
  await press("Delete location");
  expect(await screen.findByRole("header", { name: "Home" }, slow)).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("header", { name: "Cabin" })).toBeNull(), slow);
}, 40_000);
