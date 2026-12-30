import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
};
const calls: { path: string; body: Record<string, string> }[] = [];
let answers: Record<string, { status: number; body?: object }>;
let online: boolean;

beforeEach(() => {
  calls.length = 0;
  online = true;
  answers = { login: { status: 200, body: session }, refresh: { status: 200, body: session }, logout: { status: 204 } };
  globalThis.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (!online) throw new TypeError("Network request failed");
    const path = url.split("/").pop()!;
    calls.push({ path, body: JSON.parse(init!.body as string) });
    const { status, body } = answers[path]!;
    return new Response(body ? JSON.stringify(body) : null, { status });
  }) as unknown as typeof fetch;
});

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const tab = (name: string) => fireEvent.press(screen.getByRole("tab", { name }));
const stored = () => SecureStore.getItemAsync("aqua.refreshToken");

async function fillAndSend() {
  await fireEvent.changeText(await screen.findByLabelText("Email"), "ana@example.com");
  await fireEvent.changeText(screen.getByLabelText("Password"), "correct horse");
  await press("Log in");
}

// First, because the app restores its session only once per start.
test("starts offline, comes back signed in, and signs out", async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  online = false;
  await renderRouter("./src/app");
  expect(await screen.findByText("Can't reach the server")).toBeTruthy();
  expect(await stored()).toBe("R0");
  online = true;
  await press("Try again");
  expect(await screen.findByRole("header", { name: "Home" })).toBeTruthy();
  expect(calls).toEqual([{ path: "refresh", body: { refresh_token: "R0" } }]);
  expect(await stored()).toBe("R1");

  await tab("Profile");
  online = false;
  await press("Log out");
  expect(await screen.findByText(/Can't reach the server/)).toBeTruthy();
  online = true;
  await press("Log out");
  expect(await screen.findByLabelText("valvos.dev: Log in")).toBeTruthy();
  expect(await stored()).toBeNull();
});

test("signs in; wrong details keep the email", async () => {
  answers.login = { status: 401, body: { code: "invalid_credentials", error: "x" } };
  await renderRouter("./src/app", { initialUrl: "/" });
  await fillAndSend();
  expect(await screen.findByText("Email or password is incorrect.")).toBeTruthy();
  expect(screen.getByLabelText("Email").props.value).toBe("ana@example.com");
  answers.login = { status: 200, body: session };
  await press("Log in");
  await waitFor(() => expect(screen).toHavePathname("/dashboard"));
  await tab("Profile");
  await press("Log out");
  await screen.findByLabelText("valvos.dev: Log in");
});

test("a locked account counts down and then lets me try again", async () => {
  answers.login = { status: 423, body: { code: "account_locked", error: "x", retry_after_seconds: 90 } };
  await renderRouter("./src/app", { initialUrl: "/" });
  await fillAndSend();
  expect(await screen.findByText(/This account is locked/)).toBeTruthy();
  expect(screen.getByText(/You can try again in 1:(30|29)/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Log in" })).toBeDisabled();
  const later = Date.now() + 91_000;
  const clock = jest.spyOn(Date, "now").mockImplementation(() => later);
  await waitFor(() => expect(screen.queryByText(/This account is locked/)).toBeNull(), { timeout: 3000 });
  clock.mockRestore();
  expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled();
});

test("an unconfirmed email goes to the code screen", async () => {
  answers.login = { status: 403, body: { code: "email_unverified", error: "x", verification_token: "T", code_sent: true, expires_in_seconds: 600 } };
  await renderRouter("./src/app", { initialUrl: "/" });
  await fillAndSend();
  expect(await screen.findByText("Enter the code we sent to ana@example.com.")).toBeTruthy();
});
