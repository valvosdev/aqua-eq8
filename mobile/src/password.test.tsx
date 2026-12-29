import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { renderRouter } from "expo-router/testing-library";

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
};
const calls: { path: string; body: Record<string, string> }[] = [];
let answers: Record<string, { status: number; body?: object }>;

beforeEach(() => {
  calls.length = 0;
  answers = {
    forgot: { status: 202, body: { expires_in_seconds: 600 } },
    verify: { status: 200, body: { reset_token: "RT", expires_in_seconds: 600 } },
    reset: { status: 200, body: session },
    logout: { status: 204 },
  };
  globalThis.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/health")) return new Response("{}");
    const path = url.split("/").pop()!;
    calls.push({ path, body: JSON.parse(init!.body as string) });
    const { status, body } = answers[path]!;
    return new Response(body ? JSON.stringify(body) : null, { status });
  }) as unknown as typeof fetch;
});

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const paths = () => calls.map((call) => call.path);

async function toPassword() {
  await renderRouter("./src/app", { initialUrl: "/sign-in" });
  await fireEvent.changeText(await screen.findByLabelText("Email"), "ana@example.com");
  await press("Forgot password?");
  await screen.findByText("Forgot your password?");
  expect(screen.getByLabelText("Email").props.value).toBe("ana@example.com");
  await press("Send code");
  expect(await screen.findByText("If an account exists for ana@example.com, we've sent a code.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Code"), "123 456");
  await press("Continue");
  await screen.findByText("Choose a new password");
}

test("chooses a new password and is signed in", async () => {
  await toPassword();
  await fireEvent.changeText(screen.getByLabelText("New password"), "a better horse");
  await press("Save new password");
  expect(await screen.findByText("Your garden")).toBeTruthy();
  await waitFor(() => expect(screen).toHavePathname("/dashboard"));
  expect(calls).toEqual([
    { path: "forgot", body: { email: "ana@example.com" } },
    { path: "verify", body: { email: "ana@example.com", code: "123456" } },
    { path: "reset", body: { reset_token: "RT", password: "a better horse" } },
  ]);
  await press("Account");
  await press("Sign out");
  await screen.findByText("Your garden, watered");
});

test("too slow: starts again, and back leads to sign-in", async () => {
  answers.reset = { status: 401, body: { code: "invalid_reset_token", error: "x" } };
  await toPassword();
  await fireEvent.changeText(screen.getByLabelText("New password"), "a better horse");
  await press("Save new password");
  expect(await screen.findByText(/That took too long/)).toBeTruthy();
  await waitFor(() => expect(screen).toHavePathname("/forgot-password"));
  await waitFor(() => router.back());
  await waitFor(() => expect(screen).toHavePathname("/sign-in"));
});

test("a wrong code, and back to the email without sending again", async () => {
  await toPassword();
  await waitFor(() => router.back());
  await waitFor(() => expect(screen).toHavePathname("/forgot-password/code"));
  expect(screen.getByLabelText("Code").props.value).toBe("123456");
  answers.verify = { status: 400, body: { code: "invalid_code", error: "x" } };
  await fireEvent.changeText(screen.getByLabelText("Code"), "654321");
  await press("Continue");
  expect(await screen.findByText(/wrong or has expired/)).toBeTruthy();
  await press("Use a different email");
  await waitFor(() => expect(screen).toHavePathname("/forgot-password"));
  await press("Send code");
  await waitFor(() => expect(screen).toHavePathname("/forgot-password/code"));
  expect(paths()).toEqual(["forgot", "verify", "verify"]);
});

test.each(["code", "new"])("step %s without the ones before", async (step) => {
  await renderRouter("./src/app", { initialUrl: `/forgot-password/${step}` });
  expect(await screen.findByText("Forgot your password?")).toBeTruthy();
});
