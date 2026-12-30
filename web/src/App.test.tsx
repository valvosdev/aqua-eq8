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

test("opens the start screen and connects to the address in config.json", async () => {
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Your garden, watered" })).toBeVisible();
  expect(await screen.findByText("Connected to the server")).toBeVisible();
  expect(server.calls).toEqual(["/config.json", "https://api.test/health"]);
});

test("says that the API is down, and tries again", async () => {
  server.up = false;
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
  server.up = true;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Connected to the server")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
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
