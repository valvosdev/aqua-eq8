import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";

const calls: { path: string; body: Record<string, string> }[] = [];
let answers: Record<string, { status: number; body: object }>;

beforeEach(() => {
  calls.length = 0;
  answers = {
    register: { status: 201, body: { verification_token: "T1", email: "ana@example.com", code_sent: true, expires_in_seconds: 600 } },
    verify: {
      status: 200,
      body: {
        access_token: "A", refresh_token: "R", expires_in_seconds: 900,
        user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
      },
    },
  };
  globalThis.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.split("/").pop()!;
    calls.push({ path, body: JSON.parse(init!.body as string) });
    if (path === "logout") return new Response(null, { status: 204 });
    return new Response(JSON.stringify(answers[path]!.body), { status: answers[path]!.status });
  }) as unknown as typeof fetch;
});

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));

async function fillAndSend() {
  await fireEvent.changeText(await screen.findByLabelText("Full name"), "Ana Pop");
  await fireEvent.changeText(screen.getByLabelText("Email"), "ana@example.com");
  await fireEvent.changeText(screen.getByLabelText("Password"), "correct horse");
  await press("Create account");
}

test("signs up, confirms and is signed in", async () => {
  await renderRouter("./src/app");
  await fireEvent.press(await screen.findByRole("button", { name: "Sign up" }));
  await fillAndSend();
  expect(await screen.findByText("Enter the code we sent to ana@example.com.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Code"), "123 456");
  await press("Confirm email");
  expect(await screen.findByRole("header", { name: "Home" })).toBeTruthy();
  await waitFor(() => expect(screen).toHavePathname("/dashboard"));
  await fireEvent.press(screen.getByRole("tab", { name: "Profile" }));
  await press("Log out");
  expect(await screen.findByLabelText("valvos.dev: Log in")).toBeTruthy();
  expect(calls).toEqual([
    { path: "register", body: { name: "Ana Pop", email: "ana@example.com", password: "correct horse" } },
    { path: "verify", body: { verification_token: "T1", code: "123456" } },
    { path: "logout", body: { refresh_token: "R" } },
  ]);
});

test("problems appear next to their field", async () => {
  await renderRouter("./src/app", { initialUrl: "/sign-up" });
  const email = await screen.findByLabelText("Email");
  await fireEvent.changeText(email, "ana");
  expect(screen.queryByText("Enter an email like name@example.com.")).toBeNull();
  await fireEvent(email, "blur");
  expect(screen.getByText("Enter an email like name@example.com.")).toBeTruthy();
  await press("Create account");
  expect(await screen.findByText("Enter your name, up to 100 characters.")).toBeTruthy();
  expect(screen.getByText("Use at least 8 characters.")).toBeTruthy();
  expect(calls).toEqual([]);
});

test("a wrong code, and the wait before another one", async () => {
  answers.verify = { status: 400, body: { code: "invalid_code", error: "x" } };
  await renderRouter("./src/app", { initialUrl: "/sign-up" });
  await fillAndSend();
  await fireEvent.changeText(await screen.findByLabelText("Code"), "123456");
  await press("Confirm email");
  expect(await screen.findByText(/wrong or has expired/)).toBeTruthy();
  expect(screen.getByRole("button", { name: /Send a new code in/ })).toBeDisabled();
  await press("Use a different email");
  await waitFor(() => expect(screen).toHavePathname("/sign-up"));
});

test("the code screen without a sign-up", async () => {
  await renderRouter("./src/app", { initialUrl: "/confirm-email" });
  expect(await screen.findByLabelText("valvos.dev: Create your account")).toBeTruthy();
});
