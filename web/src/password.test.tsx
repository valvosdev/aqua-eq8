import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

const session = { access_token: "A", expires_in_seconds: 900, user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" } };
const refuse = (status: number, code: string, extra = {}) => ({ status, body: { code, error: "x", ...extra } });
const calls: { path: string; body: Record<string, string> }[] = [];
let answers: Record<string, { status: number; body: object }>;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  calls.length = 0;
  answers = {
    forgot: { status: 202, body: { expires_in_seconds: 600 } },
    verify: { status: 200, body: { reset_token: "RT", expires_in_seconds: 600 } },
    reset: { status: 200, body: session },
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/config.json") return new Response('{"apiUrl":"https://api.test"}');
    if (url.endsWith("/health")) return new Response("{}");
    const path = url.split("/").pop()!;
    calls.push({ path, body: JSON.parse(init!.body as string) });
    return new Response(JSON.stringify(answers[path]!.body), { status: answers[path]!.status });
  });
});
afterEach(() => vi.useRealTimers());

const paths = () => calls.map((call) => call.path);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const heading = (name: string) => screen.findByRole("heading", { name });

function open(path: string) {
  window.history.replaceState(null, "", path);
  return render(<App />);
}

async function toCode(user = userEvent.setup()) {
  await user.type(await screen.findByLabelText("Email"), "Ana@Example.com{Enter}");
  await heading("Enter the code");
}
async function toPassword() {
  await toCode();
  await userEvent.type(screen.getByLabelText("Code"), "123 456{Enter}");
  await heading("Choose a new password");
}

test("from sign-in to a new password, signed in at the end", async () => {
  open("/sign-in");
  await userEvent.type(await screen.findByLabelText("Email"), "ana@example.com");
  await userEvent.click(screen.getByRole("link", { name: "Forgot password?" }));
  await heading("Forgot your password?");
  expect(screen.getByLabelText("Email")).toHaveValue("ana@example.com");
  await userEvent.click(button("Send code"));
  await heading("Enter the code");
  expect(screen.getByText("If an account exists for ana@example.com, we've sent a code.")).toBeVisible();
  await userEvent.type(screen.getByLabelText("Code"), "123 456{Enter}");
  await heading("Choose a new password");
  await userEvent.type(screen.getByLabelText("New password"), "a better horse{Enter}");
  await heading("Welcome, Ana Pop");
  expect(calls).toEqual([
    { path: "forgot", body: { email: "ana@example.com" } },
    { path: "verify", body: { email: "ana@example.com", code: "123456" } },
    { path: "reset", body: { reset_token: "RT", password: "a better horse" } },
  ]);
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/RT|better horse/);
});

test("going back keeps the code, without sending or checking it again", async () => {
  open("/forgot-password");
  await toPassword();
  act(() => window.history.back());
  await heading("Enter the code");
  expect(screen.getByLabelText("Code")).toHaveValue("123456");
  await userEvent.click(screen.getByRole("link", { name: "Use a different email" }));
  await heading("Forgot your password?");
  await userEvent.click(button("Send code"));
  await heading("Enter the code");
  await userEvent.click(button("Continue"));
  await heading("Choose a new password");
  expect(paths()).toEqual(["forgot", "verify"]);
});

test("another email needs its own code", async () => {
  open("/forgot-password");
  await toPassword();
  act(() => window.history.go(-2));
  await heading("Forgot your password?");
  await userEvent.clear(screen.getByLabelText("Email"));
  await userEvent.type(screen.getByLabelText("Email"), "ion@example.com{Enter}");
  await heading("Enter the code");
  expect(screen.getByLabelText("Code")).toHaveValue("");
  expect(calls.at(-1)).toEqual({ path: "forgot", body: { email: "ion@example.com" } });
});

test("a wrong code, then a new one after the wait", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  answers.verify = refuse(400, "invalid_code");
  open("/forgot-password");
  await toCode(user);
  await user.type(screen.getByLabelText("Code"), "123456{Enter}");
  expect(await screen.findByText(/wrong or has expired/)).toBeVisible();
  expect(screen.getByLabelText("Code")).toHaveFocus();
  await user.click(button(/Send a new code in/));
  expect(paths()).toEqual(["forgot", "verify"]);
  await act(() => vi.advanceTimersByTimeAsync(61_000));
  await user.click(button("Send a new code"));
  expect(await screen.findByText(/we've sent a new code/)).toBeVisible();
  expect(screen.getByLabelText("Code")).toHaveValue("");
  expect(paths()).toEqual(["forgot", "verify", "forgot"]);
});

test("too slow: the flow starts again and says why", async () => {
  answers.reset = refuse(401, "invalid_reset_token");
  open("/forgot-password");
  await toPassword();
  await userEvent.type(screen.getByLabelText("New password"), "a better horse{Enter}");
  await heading("Forgot your password?");
  expect(screen.getByText(/That took too long/)).toBeVisible();
  await userEvent.click(button("Send code"));
  await heading("Enter the code");
  expect(screen.getByLabelText("Code")).toHaveValue("");
  expect(paths()).toEqual(["forgot", "verify", "reset", "forgot"]);
});

test("a weak password stays here", async () => {
  open("/forgot-password");
  await toPassword();
  await userEvent.type(screen.getByLabelText("New password"), "short{Enter}");
  expect(await screen.findByText("Use at least 8 characters.")).toBeVisible();
  expect(paths()).toEqual(["forgot", "verify"]);
});

test.each(["code", "new"])("step %s opened directly starts at the beginning", async (step) => {
  open(`/forgot-password/${step}`);
  await heading("Forgot your password?");
  expect(window.location.pathname).toBe("/forgot-password");
});

test("leaving the flow forgets the token", async () => {
  open("/forgot-password");
  await toPassword();
  act(() => window.history.go(-2));
  await userEvent.click(await screen.findByRole("link", { name: "Back to sign in" }));
  await heading("Sign in");
  expect(screen.getByLabelText("Email")).toHaveValue("Ana@Example.com");
  await userEvent.click(screen.getByRole("link", { name: "Forgot password?" }));
  await userEvent.click(await screen.findByRole("button", { name: "Send code" }));
  await heading("Enter the code");
  expect(screen.getByLabelText("Code")).toHaveValue("");
});

test("a locked account and a taken email lead here", async () => {
  answers.login = refuse(423, "account_locked", { retry_after_seconds: 840 });
  const page = open("/sign-in");
  await userEvent.type(await screen.findByLabelText("Email"), "ana@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "wrong horse{Enter}");
  await userEvent.click(await screen.findByRole("link", { name: "Reset your password" }));
  await heading("Forgot your password?");
  expect(screen.getByLabelText("Email")).toHaveValue("ana@example.com");
  page.unmount();

  answers.register = refuse(409, "email_taken");
  open("/sign-up");
  await userEvent.type(await screen.findByLabelText("Name"), "Ana Pop");
  await userEvent.type(screen.getByLabelText("Email"), "ana@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "correct horse{Enter}");
  await userEvent.click(await screen.findByRole("link", { name: "Reset password" }));
  await waitFor(() => expect(window.location.pathname).toBe("/forgot-password"));
  expect(await screen.findByLabelText("Email")).toHaveValue("ana@example.com");
});
