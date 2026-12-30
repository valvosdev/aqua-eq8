import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

let role: string;
let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
let locations: { id: string; name: string; address: string; time_zone: string }[];
let calls: unknown[][];
let refuse: string | undefined;
let isDown: boolean;

const home = { id: "l1", name: "Home", address: "1 High Street", time_zone: "Europe/London" };
const cabin = { id: "l2", name: "Cabin", address: "", time_zone: "America/New_York" };
const garden = (more: object = {}) => ({ id: "d", name: "Garden", last_seen_at: null, activity: [], zones: [], location: home, clock: "saved", ...more });

beforeEach(() => {
  localStorage.setItem("aqua.session", "cookie");
  role = "OWNER";
  stream = undefined;
  locations = [home, cabin];
  calls = [];
  refuse = undefined;
  isDown = false;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url === "/config.json") return json({ apiUrl: "https://api.test" });
    if (url.endsWith("/stream"))
      return new Response(new ReadableStream({ start: (c) => void (stream = c) }), { headers: { "Content-Type": "text/event-stream" } });
    const path = url.replace("https://api.test/api/v1", "");
    const method = init?.method ?? "GET";
    if (method === "GET" && /^\/(locations|time-zones)$/.test(path)) {
      if (isDown) return json({ code: "internal_error", error: "" }, 500);
      return json(path === "/locations" ? { locations } : { time_zones: ["America/New_York", "Europe/London", "UTC"] });
    }
    if (/^\/(locations|devices)/.test(path)) {
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push([method, path, body]);
      if (refuse) return json({ code: refuse, error: "" }, 409);
      if (method === "DELETE") locations = locations.filter(({ id }) => !path.endsWith(id));
      if (method === "DELETE" || path.startsWith("/devices")) return new Response(null, { status: 204 });
      const saved = { ...body, id: path.split("/")[2] ?? "l3" };
      locations = [...locations.filter(({ id }) => id !== saved.id), saved];
      return json(saved);
    }
    return json({ access_token: "A", expires_in_seconds: 900, user: { id: "u", name: "Ana", email: "a@example.com" }, account: { id: "a", name: "Ana", role } });
  });
});
afterEach(() => localStorage.clear());

async function open(path: string, device: object = garden()) {
  window.history.replaceState(null, "", path);
  render(<App />);
  await waitFor(() => expect(stream).toBeDefined());
  await act(async () => stream!.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify({ devices: [device] })}\n\n`)));
}
const click = async (kind: "link" | "button", name: string) => userEvent.click(await screen.findByRole(kind, { name }));

test("an owner adds a location with a time zone from the list", async () => {
  await open("/garden");
  expect(await screen.findByText("1 High Street")).toBeVisible();
  expect(screen.getByText("America/New York")).toBeVisible();
  await click("link", "Add a location");
  await click("button", "Save location");
  expect(await screen.findByText("Enter a name, up to 40 characters.")).toBeVisible();
  expect(screen.getByLabelText("Name")).toHaveFocus();
  await userEvent.type(screen.getByLabelText("Name"), " Allotment ");
  await userEvent.selectOptions(screen.getByLabelText("Time zone"), "Europe/London");
  await click("button", "Save location");
  expect(await screen.findByText("Allotment")).toBeVisible();
  expect(calls).toEqual([["POST", "/locations", { name: "Allotment", address: "", time_zone: "Europe/London" }]]);
});

test("moving the controller says that it still has to hear about its new time zone", async () => {
  await open("/garden");
  await click("link", "Move to another location");
  expect(await screen.findByText("Now here")).toBeVisible();
  await click("button", "Choose Cabin");
  expect(await screen.findByText("At Cabin")).toBeVisible();
  expect(screen.getByText(/doesn't have this location's time zone yet/)).toBeVisible();
  expect(calls).toEqual([["PUT", "/devices/d/location", { location_id: "l2" }]]);
});

test("a location is deleted only after a question, and not while a controller is there", async () => {
  await open("/garden/locations/l1");
  await click("button", "Delete location");
  const dialog = screen.getByRole("dialog", { name: "Delete “Home”?" });
  expect(within(dialog).getByRole("button", { name: "Keep it" })).toHaveFocus();
  await userEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
  expect(calls).toEqual([]);

  refuse = "location_in_use";
  await click("button", "Delete location");
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete location" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("There is a controller at this location.");

  refuse = undefined;
  await click("button", "Delete location");
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete location" }));
  expect(await screen.findByText("Cabin")).toBeVisible();
  expect(screen.queryByText("1 High Street")).toBeNull();
});

test("a member sees locations but can't change them", async () => {
  role = "MEMBER";
  await open("/garden");
  expect(await screen.findByText("1 High Street")).toBeVisible();
  for (const name of ["Add a location", "Change Home", "Move to another location"]) expect(screen.queryByRole("link", { name })).toBeNull();
});

test("a controller from before locations, and a list that doesn't load", async () => {
  isDown = true;
  await open("/garden", garden({ location: null }));
  expect(await screen.findByRole("link", { name: "Set location" })).toBeVisible();
  expect(await screen.findByText("Can't load your locations")).toBeVisible();
  isDown = false;
  await click("button", "Try again");
  expect(await screen.findByText("Cabin")).toBeVisible();
});

test("schedules say by which clock they run", async () => {
  await open("/schedules", garden({ location: cabin, schedules: [] }));
  expect(await screen.findByText("Times are local to Cabin (America/New York).")).toBeVisible();
});
