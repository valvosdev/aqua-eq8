import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";

test("opens the login screen, and says when the server can't be reached", async () => {
  const fetchMock = jest.fn().mockRejectedValue(new TypeError("Network request failed"));
  globalThis.fetch = fetchMock;
  await renderRouter("./src/app");
  expect(await screen.findByLabelText("valvos.dev: Log in")).toBeTruthy();
  expect(screen.getByText("Open garden & flow control")).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByLabelText("Email"), "ana@example.com");
  await fireEvent.changeText(screen.getByLabelText("Password"), "correct horse");
  await fireEvent.press(screen.getByRole("button", { name: "Log in" }));
  expect(await screen.findByText(/Can't reach the server/)).toBeTruthy();
  expect(fetchMock.mock.calls[0][0]).toMatch(/^http:\/\/[^/]+:4020\/api\/v1\/auth\/login$/);
});

test("going back from sign-up leads to login", async () => {
  await renderRouter("./src/app");
  await fireEvent.press(await screen.findByRole("button", { name: "Sign up" }));
  await waitFor(() => expect(screen).toHavePathname("/sign-up"));
  await fireEvent.press(screen.getByRole("button", { name: "Log in" }));
  await waitFor(() => expect(screen).toHavePathname("/"));
});
