import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

const server = { config: '{"apiUrl":"https://api.test"}', up: true, calls: [] as string[] };

beforeEach(() => {
  Object.assign(server, { config: '{"apiUrl":"https://api.test"}', up: true, calls: [] });
  vi.stubGlobal("fetch", async (url: string) => {
    server.calls.push(url);
    if (url === "/config.json") return new Response(server.config);
    if (!server.up) throw new TypeError("Failed to fetch");
    return new Response('{"message":"healthy"}');
  });
});

test("opens the login page, and connects to the address in config.json", async () => {
  render(<App />);
  expect(await screen.findByRole("heading", { name: "valvos.dev: Log in" })).toBeVisible();
  expect(screen.getByText("Open garden & flow control")).toBeVisible();
  expect(window.location.pathname).toBe("/sign-in");
  expect(server.calls).toEqual(["/config.json"]);

  server.up = false;
  await userEvent.type(screen.getByLabelText("Email"), "ana@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "correct horse{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
  expect(server.calls).toEqual(["/config.json", "https://api.test/api/v1/auth/login"]);
});

test("says that its settings are broken", async () => {
  server.config = '{"apiUrl":"javascript:alert(1)"}';
  render(<App />);
  expect(await screen.findByRole("alert", {}, { timeout: 4000 })).toHaveTextContent("isn't set up correctly");
});

test("an unknown address", async () => {
  window.history.replaceState(null, "", "/nowhere");
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Page not found" })).toBeVisible();
});
