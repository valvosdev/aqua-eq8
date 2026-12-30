import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => new Response('{"message":"healthy"}'));
  globalThis.fetch = fetchMock;
});

test("opens the start screen and connects", async () => {
  await renderRouter("./src/app");
  expect(await screen.findByText("Your garden, watered")).toBeTruthy();
  expect(await screen.findByText("Connected to the server")).toBeTruthy();
  expect(fetchMock.mock.calls[0][0]).toMatch(/^http:\/\/[^/]+:4020\/health$/);
});

test("says that the API is down, and tries again", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
  await renderRouter("./src/app");
  expect(await screen.findByText("Can't reach the server")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Connected to the server")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Can't reach the server")).toBeNull());
});
