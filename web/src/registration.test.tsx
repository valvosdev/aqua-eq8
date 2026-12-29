import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

type Answer = { status: number; body: object };
const calls: { path: string; body: Record<string, string> }[] = [];
let answers: Record<string, Answer | (() => Promise<Answer>)>;

const registered = { status: 201, body: { verification_token: "T1", email: "ana@example.com", code_sent: true, expires_in_seconds: 600 } };
const session = {
  status: 200,
  body: { access_token: "A", expires_in_seconds: 900, user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" } },
};
const refuse = (status: number, code: string, extra = {}) => ({ status, body: { code, error: "x", ...extra } });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  calls.length = 0;
  answers = { register: registered, verify: session, resend: { status: 200, body: { code_sent: true, expires_in_seconds: 600 } } };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/config.json") return new Response('{"apiUrl":"https://api.test"}');
    if (url.endsWith("/health")) return new Response("{}");
    const path = url.split("/").pop()!;
    calls.push({ path, body: JSON.parse(init!.body as string) });
    const answer = answers[path]!;
    const { status, body } = typeof answer === "function" ? await answer() : answer;
    return new Response(JSON.stringify(body), { status });
  });
});
afterEach(() => vi.useRealTimers());

const button = (name: string | RegExp) => screen.getByRole("button", { name });

async function open(path: string) {
  window.history.replaceState(null, "", path);
  const view = render(<App />);
  await screen.findByRole("heading");
  return view;
}

async function fillAndSend(user = userEvent.setup()) {
  await user.type(screen.getByLabelText("Name"), "Ana Pop");
  await user.type(screen.getByLabelText("Email"), "Ana@example.com");
  await user.type(screen.getByLabelText("Password"), "correct horse");
  await user.click(button("Create account"));
}

test("signs up, confirms and is signed in", async () => {
  await open("/");
  await userEvent.click(screen.getByRole("link", { name: "Create account" }));
  await fillAndSend();
  expect(await screen.findByText("Enter the code we sent to ana@example.com.")).toBeVisible();
  expect(calls[0]).toEqual({ path: "register", body: { name: "Ana Pop", email: "Ana@example.com", password: "correct horse" } });
  expect(window.location.href).not.toContain("T1");

  expect(screen.getByLabelText("Code")).toHaveFocus();
  await userEvent.paste("123 456");
  await userEvent.click(button("Confirm email"));
  expect(await screen.findByRole("heading", { name: "Welcome, Ana Pop" })).toBeVisible();
  expect(calls[1]).toEqual({ path: "verify", body: { verification_token: "T1", code: "123456" } });
  expect(sessionStorage.length).toBe(0);
});

test("a problem appears on leaving a field, not while typing, and goes once it changes", async () => {
  await open("/sign-up");
  const email = screen.getByLabelText("Email");
  await userEvent.type(email, "ana");
  expect(email).toHaveAttribute("aria-invalid", "false");
  await userEvent.tab();
  expect(email).toBeInvalid();
  expect(email).toHaveAccessibleDescription("Enter an email like name@example.com.");
  await userEvent.type(email, "@");
  expect(email).toHaveAttribute("aria-invalid", "false");
});

test("sending an empty form shows every problem and calls nothing", async () => {
  await open("/sign-up");
  await userEvent.click(button("Create account"));
  expect(screen.getByLabelText("Name")).toHaveFocus();
  for (const label of ["Name", "Email", "Password"]) expect(screen.getByLabelText(label)).toBeInvalid();
  expect(calls).toEqual([]);
});

test("showing the password", async () => {
  await open("/sign-up");
  const password = screen.getByLabelText("Password");
  await userEvent.type(password, "short");
  await userEvent.click(button("Show password"));
  expect(password).toHaveAttribute("type", "text");
  expect(password).toHaveFocus();
  expect(password).toHaveAttribute("aria-invalid", "false");
});

test("an email that is taken", async () => {
  answers.register = refuse(409, "email_taken");
  await open("/sign-up");
  await fillAndSend();
  const email = screen.getByLabelText("Email");
  expect(await screen.findByText("This email already has an account.")).toBeVisible();
  expect(email).toHaveFocus();
  await userEvent.tab();
  expect(email).toBeInvalid(); // leaving the field doesn't forget it
  expect(screen.getByLabelText("Password")).toHaveValue("correct horse");
});

test("the server is down: what was typed stays", async () => {
  answers.register = () => Promise.reject(new TypeError("Failed to fetch"));
  await open("/sign-up");
  await fillAndSend();
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
  expect(screen.getByLabelText("Name")).toHaveValue("Ana Pop");
  answers.register = registered;
  await userEvent.click(button("Create account"));
  expect(await screen.findByRole("heading", { name: "Confirm your email" })).toBeVisible();
});

test("the email couldn't be sent: another code can be asked for at once", async () => {
  answers.register = { ...registered, body: { ...registered.body, code_sent: false } };
  await open("/sign-up");
  await fillAndSend();
  expect(await screen.findByText(/We couldn't send the code to ana@example.com/)).toBeVisible();
  await userEvent.click(button("Send a new code"));
  expect(await screen.findByText(/We sent a new code/)).toBeVisible();
  expect(calls.at(-1)).toEqual({ path: "resend", body: { verification_token: "T1" } });
});

test("wrong codes, then too many", async () => {
  await open("/sign-up");
  await fillAndSend();
  const code = await screen.findByLabelText("Code");
  await userEvent.type(code, "123");
  await userEvent.click(button("Confirm email"));
  expect(code).toHaveAccessibleDescription("Enter the 6 digits from the email.");
  expect(calls).toHaveLength(1);

  answers.verify = refuse(400, "invalid_code");
  await userEvent.type(code, "456");
  await userEvent.click(button("Confirm email"));
  expect(await screen.findByText(/wrong or has expired/)).toBeVisible();
  expect(code).toHaveFocus();

  answers.verify = refuse(400, "code_attempts_exceeded");
  await userEvent.click(button("Confirm email"));
  expect(await screen.findByText("Too many wrong tries. Ask for a new code.")).toBeVisible();
});

test("two fast clicks send one request", async () => {
  let finish = (_: Answer) => {};
  answers.verify = () => new Promise((resolve) => (finish = resolve));
  await open("/sign-up");
  await fillAndSend();
  await userEvent.type(await screen.findByLabelText("Code"), "123456");
  const confirm = button("Confirm email");
  await userEvent.dblClick(confirm);
  expect(confirm).toHaveAccessibleName("Confirming…");
  await act(async () => finish(session));
  expect(await screen.findByRole("heading", { name: "Welcome, Ana Pop" })).toBeVisible();
  expect(calls.filter((c) => c.path === "verify")).toHaveLength(1);
});

test("waits between codes, and says when the hour's codes are used up", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await open("/sign-up");
  await fillAndSend(user);
  await user.click(await screen.findByRole("button", { name: /Send a new code in (1:00|0:5\d)/ }));
  expect(calls).toHaveLength(1);

  await act(() => vi.advanceTimersByTimeAsync(61_000));
  answers.resend = refuse(429, "too_many_codes", { retry_after_seconds: 1800 });
  await user.click(button("Send a new code"));
  expect(await screen.findByRole("alert")).toHaveTextContent("You can ask again in 30 minutes.");
  expect(button(/Send a new code in (30:0\d|29:5\d)/)).toHaveAttribute("aria-disabled", "true");
});

test("a reload stays on the code screen; another email can be used", async () => {
  const page = await open("/sign-up");
  await fillAndSend();
  await screen.findByRole("heading", { name: "Confirm your email" });
  page.unmount();
  render(<App />);
  expect(await screen.findByText("Enter the code we sent to ana@example.com.")).toBeVisible();

  await userEvent.click(screen.getByRole("link", { name: "Use a different email" }));
  expect(await screen.findByLabelText("Email")).toHaveValue("ana@example.com");
  expect(screen.getByLabelText("Password")).toHaveValue("");
});

test.each([
  [401, "invalid_verification_token", "This sign-up is no longer valid"],
  [409, "email_taken", "This email is already confirmed."],
])("a sign-up that ended: %i %s", async (status, code, text) => {
  answers.verify = refuse(status, code);
  await open("/sign-up");
  await fillAndSend();
  await userEvent.type(await screen.findByLabelText("Code"), "123456{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
});

test("the code screen without a sign-up", async () => {
  sessionStorage.setItem("aqua.pendingSignUp", "{broken");
  await open("/confirm-email");
  expect(await screen.findByRole("heading", { name: "Create your account" })).toBeVisible();
});
