import { fireEvent, screen } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";

jest.mock("expo/fetch", () => ({ fetch: jest.fn().mockRejectedValue(new TypeError("no network")) }));

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "VIEWER" },
};

test("a viewer only looks", async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(session))) as unknown as typeof fetch;
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByRole("header", { name: "Home" });
  await fireEvent.press(screen.getByRole("button", { name: "Normal" }));
  await screen.findByText("1/1 online");
  await fireEvent.press(screen.getByRole("tab", { name: "Garden" }));
  await screen.findByText("8 zones");
  expect(screen.queryByRole("button", { name: "Rename zones" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Set up again" })).toBeNull();
  await fireEvent.press(screen.getByRole("tab", { name: "Schedule" }));
  expect(await screen.findByText("Morning lawns")).toBeTruthy();
  expect(screen.getByText("You can look at the schedules, but not change them.")).toBeTruthy();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByRole("button", { name: /^(Change|Set up)/ })).toBeNull();
});
