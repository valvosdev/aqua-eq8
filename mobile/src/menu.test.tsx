import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";

jest.mock("expo/fetch", () => ({ fetch: jest.fn().mockRejectedValue(new TypeError("no network")) }));

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
};
const tab = (name: string) => screen.getByRole("tab", { name });
const go = (name: string) => fireEvent.press(tab(name));
const slow = { timeout: 5_000 }; // the demo's own delays

test("the menu is on every page, and a second tap goes to the first page of a part", async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(session))) as unknown as typeof fetch;
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByRole("header", { name: "Home" });
  await fireEvent.press(screen.getByRole("button", { name: "Normal" }));
  expect(screen.getAllByRole("tab")).toHaveLength(4);
  expect(tab("Home")).toBeSelected();

  await go("Schedule");
  await fireEvent.press(await screen.findByRole("button", { name: "Change Morning lawns" }, slow));
  await screen.findByRole("button", { name: "Save schedule" });
  expect(tab("Schedule")).toBeSelected();
  expect(screen.getByRole("header", { name: "Schedule 1" })).toBeTruthy();
  expect(screen.getByText("1/1 online")).toBeTruthy();
  await go("Profile");
  expect(await screen.findByRole("header", { name: "Profile" })).toBeTruthy();
  expect(screen.getByText("1/1 online")).toBeTruthy();
  expect(await screen.findByText("Ana Pop")).toBeTruthy();
  expect(screen).toHavePathname("/profile");
  await go("Schedule");
  expect(screen).toHavePathname("/schedules/1"); // where it was left
  await go("Schedule");
  await waitFor(() => expect(screen).toHavePathname("/schedules"));
  await go("Garden");
  expect(await screen.findByRole("header", { name: "Home garden" })).toBeTruthy();
  expect(screen.getByText("Controller online")).toBeTruthy();
}, 20_000);

test("adding a controller from Home leaves the Garden page behind it", async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByRole("header", { name: "Home" });
  await fireEvent.press(screen.getByRole("button", { name: "No controller" }));
  await fireEvent.press(await screen.findByRole("button", { name: "Add a controller" }));
  expect(await screen.findByRole("header", { name: "Set up your controller" })).toBeTruthy();
  expect(tab("Garden")).toBeSelected();
  await fireEvent.press(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByRole("header", { name: "Garden" })).toBeTruthy();
  expect(screen).toHavePathname("/garden");
}, 20_000);
