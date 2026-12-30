import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

const body = { access_token: "A", expires_in_seconds: 900, user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" } };
const signedIn = { status: 200, body };
const refuse = (status: number, code: string, extra = {}) => ({ status, body: { code, error: "x", ...extra } });
const server = { online: true, calls: [] as string[], answers: {} as Record<string, { status: number; body?: object }> };

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  Object.assign(server, { online: true, calls: [], answers: { login: signedIn, refresh: signedIn, logout: { status: 204 } } });
  vi.stubGlobal("fetch", async (url: string) => {
    if (url === "/config.json") return new Response('{"apiUrl":"https://api.test"}');
    if (!server.online) throw new TypeError("Failed to fetch");
    if (url.endsWith("/health")) return new Response("{}");
    const path = url.split("/").pop()!;
    if (path === "stream") return new Response("{}", { status: 503 }); // the dashboard's own business
    server.calls.push(path);
    const { status, body } = server.answers[path]!;
    return new Response(body ? JSON.stringify(body) : null, { status });
  });
});
afterEach(() => vi.useRealTimers());

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const heading = (name: string) => screen.findByRole("heading", { name });

function open(path: string) {
  window.history.replaceState(null, "", path);
  return render(<App />);
}

async function fillAndSend(user = userEvent.setup()) {
  await user.type(await screen.findByLabelText("Email"), "ana@example.com");
  await user.type(screen.getByLabelText("Password"), "correct horse{Enter}");
}

test("asking for a page while signed out: sign in, then that page", async () => {
  open("/dashboard?tab=2");
  await heading("Sign in");
  expect(server.calls).toEqual([]); // no session here: the server isn't asked
  await fillAndSend();
  await heading("Your garden");
  expect(window.location.pathname + window.location.search).toBe("/dashboard?tab=2");
});

test("a reload stays signed in, and the start page moves on", async () => {
  const page = open("/sign-in");
  await fillAndSend();
  await heading("Your garden");
  page.unmount();
  open("/");
  await heading("Your garden");
  expect(server.calls).toEqual(["login", "refresh"]);
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('"A"');
});

test("signing out; going back doesn't show the dashboard", async () => {
  open("/sign-in");
  await fillAndSend();
  await heading("Your garden");
  await userEvent.click(screen.getByRole("link", { name: "Account" }));
  await userEvent.click(button("Sign out"));
  await heading("Sign in");
  expect(server.calls).toEqual(["login", "logout"]);
  act(() => window.history.back());
  await waitFor(() => expect(screen.queryByText("Your garden")).toBeNull());
  await heading("Sign in");
  expect(localStorage.length).toBe(0);
});

test("signing out without the server says so", async () => {
  open("/sign-in");
  await fillAndSend();
  await heading("Your garden");
  await userEvent.click(screen.getByRole("link", { name: "Account" }));
  server.online = false;
  await userEvent.click(button("Sign out"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
  expect(button("Sign out")).toHaveAttribute("aria-disabled", "false");
});

test("a session that ended meanwhile", async () => {
  localStorage.setItem("aqua.session", "cookie");
  server.answers.refresh = refuse(401, "invalid_session");
  open("/dashboard");
  await heading("Sign in");
  expect(screen.getByText("Your session has ended. Sign in again.")).toBeVisible();
});

test("the server is down at the start: nobody is signed out", async () => {
  localStorage.setItem("aqua.session", "cookie");
  server.online = false;
  open("/dashboard");
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
  await userEvent.click(button("Try again"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
  server.online = true;
  await userEvent.click(button("Try again"));
  await heading("Your garden");
});

test("wrong details keep the email and point at the password", async () => {
  server.answers.login = refuse(401, "invalid_credentials");
  open("/sign-in");
  await fillAndSend();
  expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
  expect(screen.getByLabelText("Email")).toHaveValue("ana@example.com");
  expect(screen.getByLabelText("Password")).toHaveFocus();
});

test("an empty form", async () => {
  open("/sign-in");
  await heading("Sign in");
  await userEvent.click(button("Sign in"));
  expect(screen.getByLabelText("Email")).toHaveFocus();
  expect(screen.getByText("Enter your password.")).toBeVisible();
  expect(server.calls).toEqual([]);
});

test("a locked account counts down; another email can be tried", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  server.answers.login = refuse(423, "account_locked", { retry_after_seconds: 840 });
  open("/sign-in");
  await fillAndSend(user);
  expect(await screen.findByRole("alert")).toHaveTextContent("This account is locked");
  expect(screen.getByText(/You can try again in 1[34]:\d\d\./)).toBeVisible();
  await user.click(button("Sign in"));
  expect(server.calls).toEqual(["login"]);

  await user.type(screen.getByLabelText("Email"), "x");
  expect(screen.queryByRole("alert")).toBeNull();
  await user.type(screen.getByLabelText("Email"), "{Backspace}");
  expect(screen.getByRole("alert")).toBeVisible();

  await act(() => vi.advanceTimersByTimeAsync(841_000));
  expect(screen.queryByRole("alert")).toBeNull();
  server.answers.login = signedIn;
  await user.click(button("Sign in"));
  await heading("Your garden");
});

test("an unconfirmed email goes to the code screen", async () => {
  server.answers.login = refuse(403, "email_unverified", { verification_token: "T", code_sent: false, retry_after_seconds: 1200 });
  open("/sign-in");
  await fillAndSend();
  await heading("Confirm your email");
  expect(button(/Send a new code in (20:00|19:5\d)/)).toBeVisible();
});

test("the email goes along from sign-up to sign-in", async () => {
  open("/sign-up");
  await userEvent.type(await screen.findByLabelText("Email"), "ana@example.com");
  await userEvent.click(screen.getByRole("link", { name: "Sign in" }));
  expect(await screen.findByLabelText("Email")).toHaveValue("ana@example.com");
});
