import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

const session = { access_token: "A", expires_in_seconds: 900, user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" } };
let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  localStorage.setItem("aqua.session", "cookie");
  vi.stubGlobal("fetch", async (url: string) => new Response(url === "/config.json" ? '{"apiUrl":"https://api.test"}' : JSON.stringify(session)));
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const button = (name: string) => screen.getByRole("button", { name });
const tile = (name: string) => within(screen.getByRole("heading", { name, level: 3 }).closest("li")!);

async function open(state = "normal") {
  window.history.replaceState(null, "", "/dashboard");
  render(<App />);
  await screen.findByRole("heading", { name: "Home" });
  await user.selectOptions(screen.getByLabelText("Demo state"), state);
  await pass(450);
}

test("at a glance", async () => {
  await open();
  expect(screen.getByText("Demo data")).toBeVisible();
  expect(screen.getByText("1/1 online")).toBeVisible();
  expect(screen.getAllByText("Off")).toHaveLength(8);
  const upcoming = within(screen.getByRole("heading", { name: "Coming up" }).closest("section")!);
  expect(upcoming.getAllByText("Morning lawns")).toHaveLength(3);
  expect(upcoming.getByText(/^Tomorrow, .* · 35 min$/)).toBeVisible();
  const week = within(screen.getByRole("heading", { name: "Watering, last 7 days" }).closest("section")!);
  expect(week.getAllByRole("listitem")).toHaveLength(7);
  expect(week.getByText(/^Today: /)).toBeInTheDocument();
  expect(screen.getByText("Roses watered for 10 min")).toBeVisible();
  expect(tile("Master valve").getByText("Opens by itself when a zone needs water.")).toBeVisible();
  expect(tile("Master valve").queryByRole("button")).toBeNull();
});

test("starting a zone, step by step, and stopping it", async () => {
  await open();
  await user.click(button("Start Roses"));
  const dialog = within(screen.getByRole("dialog", { name: "Water Roses" }));
  expect(dialog.getByLabelText("10 min")).toBeChecked();
  expect(dialog.getByLabelText("10 min")).toHaveFocus();
  await user.click(dialog.getByLabelText("20 min"));
  await user.click(dialog.getByRole("button", { name: "Start watering" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(tile("Roses").getByText("Starting…")).toBeVisible();
  await pass(450);
  expect(tile("Roses").getByText("Opening master valve")).toBeVisible();
  expect(tile("Master valve").getByText("Open")).toBeVisible();
  await pass(5_100);
  expect(tile("Roses").getByText("Watering")).toBeVisible();
  expect(tile("Roses").getByText(/^20 min left$/)).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Roses: Watering");
  expect(screen.getByText("Roses turned on")).toBeVisible();

  await user.click(button("Stop Roses"));
  expect(tile("Roses").getByText("Stopping…")).toBeVisible();
  await pass(450);
  expect(screen.getAllByText("Off")).toHaveLength(8);
});

test("time runs out", async () => {
  await open();
  await user.click(button("Start Roses"));
  await user.click(screen.getByLabelText("5 min"));
  await user.click(button("Start watering"));
  await pass(5_600);
  expect(tile("Roses").getByText("Watering")).toBeVisible();
  await pass(300_000);
  expect(tile("Roses").getByText("Off")).toBeVisible();
  expect(screen.getByText("Roses watered for 5 min")).toBeVisible();
});

test("cancelling the duration starts nothing", async () => {
  await open();
  await user.click(button("Start Roses"));
  await user.click(button("Cancel"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await pass(1_000);
  expect(screen.getAllByText("Off")).toHaveLength(8);
});

test("stop all needs no confirmation", async () => {
  await open();
  for (const zone of ["Roses", "Herbs"]) {
    await user.click(button(`Start ${zone}`));
    await user.click(button("Start watering"));
    await pass(450);
  }
  await user.click(button("Stop all"));
  expect(tile("Herbs").getByText("Stopping…")).toBeVisible();
  await pass(450);
  expect(screen.getAllByText("Off")).toHaveLength(8);
});

test("no answer: back to the last known state, and another try", async () => {
  await open("failing");
  await user.click(button("Stop Front lawn"));
  await pass(5_100);
  expect(tile("Front lawn").getByRole("alert")).toHaveTextContent("The controller didn't answer. Try again.");
  expect(tile("Front lawn").getByText("Watering")).toBeVisible();
  await user.click(button("Stop Front lawn"));
  expect(tile("Front lawn").getByText("Stopping…")).toBeVisible();
  expect(tile("Front lawn").queryByRole("alert")).toBeNull();
  await user.click(button("Stop all"));
  await pass(5_100);
  expect(screen.getAllByRole("alert")).toHaveLength(2);
});

test("offline: last known states, and controls that say why they don't work", async () => {
  await open("offline");
  expect(screen.getByText(/^Last seen: /)).toBeVisible();
  expect(screen.getByText("0/1 online · watering planned").querySelector(".dot.alarm")).not.toBeNull();
  expect(tile("Front lawn").getByText("Watering (last known)")).toBeVisible();
  expect(tile("Front lawn").queryByText(/left$/)).toBeNull();
  expect(button("Start Roses")).toHaveAttribute("aria-disabled", "true");
  expect(button("Start Roses")).toHaveAccessibleDescription(/can't be switched from here/);
  await user.click(button("Start Roses"));
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(button("Stop all"));
  expect(screen.queryByText("Stopping…")).toBeNull();
});

test("empty, loading and error", async () => {
  await open("empty");
  expect(screen.getByRole("heading", { name: "No controller yet" })).toBeVisible();
  expect(screen.getByText(/with the phone app, which connects to it over Bluetooth/)).toBeVisible();
  expect(screen.getByText("No controllers yet")).toBeVisible();
  await user.selectOptions(screen.getByLabelText("Demo state"), "partly");
  await pass(450);
  expect(screen.getByText("1/2 online").querySelector(".dot.warning")).not.toBeNull();
  await user.selectOptions(screen.getByLabelText("Demo state"), "loading");
  await pass(5_000);
  expect(screen.getByTestId("placeholders").querySelectorAll(".zone")).toHaveLength(8);
  expect(screen.getByRole("status")).toHaveTextContent("Loading your garden…");
  await user.selectOptions(screen.getByLabelText("Demo state"), "error");
  await pass(450);
  expect(screen.getByRole("alert")).toHaveTextContent("Can't load your garden");
  await user.click(button("Try again"));
  expect(screen.queryByRole("alert")).toBeNull();
  await pass(450);
  expect(screen.getByRole("alert")).toBeVisible();
});

test("the menu leads to every part, and shows where I am", async () => {
  await open();
  const menu = within(screen.getByRole("navigation", { name: "Main menu" }));
  for (const [link, title, path] of [["Garden", "Garden", "/garden"], ["Schedule", "Schedules", "/schedules"], ["Profile", "Profile", "/profile"]] as const) {
    await user.click(menu.getByRole("link", { name: link }));
    expect(screen.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    expect(window.location.pathname).toBe(path);
    expect(screen.getByText("1/1 online")).toBeVisible();
    expect(menu.getByRole("link", { current: "page" })).toHaveTextContent(link);
  }
  await user.click(menu.getByRole("link", { name: "Garden" }));
  await pass(450);
  expect(screen.getByRole("heading", { name: "Home garden" })).toBeVisible();
  expect(screen.getByText("Controller online")).toBeVisible();
  expect(screen.getByText("8 zones")).toBeVisible();
});

/** The API: one stream at a time, and answers by path. */
function realServer() {
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  const server = { down: false, opened: 0, open: 0, posts: [] as unknown[], result: "sent" };
  const command = () => ({ id: "c", device_id: "d", kind: "on", zone_number: 3, status: server.result, reason: null });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body));
    if (url === "/config.json") return json({ apiUrl: "https://api.test" });
    if (server.down) throw new TypeError("no network");
    if (url.endsWith("/stream")) {
      server.opened++;
      server.open++;
      const body = new ReadableStream<Uint8Array>({ start: (controller) => void (stream = controller) });
      init!.signal!.addEventListener("abort", () => server.open--, { once: true });
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    }
    if (init?.method === "POST" && url.includes("/devices/")) {
      server.posts.push([url.replace("https://api.test/api/v1", ""), init.body && JSON.parse(init.body as string)]);
      return new Response(JSON.stringify(command()), { status: 202 });
    }
    return json(url.includes("/commands/") ? command() : session);
  });
  const send = (event: string, data: object) =>
    act(async () => {
      stream!.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      await vi.advanceTimersByTimeAsync(10);
    });
  const device = (state = "off", ends_at: string | null = null, online: boolean | null = true) => ({
    id: "d", name: "Back garden", online, last_seen_at: new Date().toISOString(),
    activity: state === "off" ? [] : [{ id: "r", zone_number: 3, source: "app", user: session.user, started_at: new Date().toISOString(), ended_at: null }],
    zones: [1, 2, 3].map((number) => ({
      number, name: `Zone ${number}`, state: number === 3 ? state : "off", is_master: number === 1, ends_at: number === 3 ? ends_at : null, max_seconds: 3600,
    })),
  });
  const drop = () =>
    act(async () => {
      server.down = true;
      stream!.error(new Error("gone"));
      await vi.advanceTimersByTimeAsync(10);
    });
  const visit = async () => {
    window.history.replaceState(null, "", "/dashboard");
    render(<App />);
    await screen.findByRole("heading", { name: "Home" });
    await pass(10);
  };
  return { server, send, device, drop, visit, command };
}

test("real data: start, on with the time left, off", async () => {
  const { server, send, device, visit, command } = realServer();
  await visit();
  expect(screen.getByTestId("placeholders")).toBeInTheDocument();
  await send("snapshot", { devices: [device()] });
  expect(screen.getByText("1/1 online")).toBeVisible();
  await send("device", device("off", null, null)); // an older firmware
  expect(screen.getByText("1 controller, not known if online")).toBeVisible();
  expect(screen.getByText(/^Last report from the controller: Today, /)).toBeVisible();
  for (const absent of ["Demo data", "Controller online", "Coming up", "Watering, last 7 days"]) expect(screen.queryByText(absent)).toBeNull();

  expect(screen.getByText("Nothing yet")).toBeVisible();

  await user.click(button("Start Zone 3"));
  await user.click(button("Start watering"));
  expect(tile("Zone 3").getByText("Starting…")).toBeVisible();
  expect(server.posts).toEqual([["/devices/d/zones/3/commands", { action: "on", seconds: 600 }]]);
  await send("device", device("on", new Date(Date.now() + 600_000).toISOString()));
  await send("command", { ...command(), status: "done" });
  expect(tile("Zone 3").getByText("Watering")).toBeVisible();
  expect(screen.getByText("Zone 3 turned on").parentElement).toHaveTextContent(/Today, .* · You$/);
  expect(tile("Zone 1").getByText("State not reported")).toBeVisible();
  expect(tile("Zone 3").getByText(/^10 min left$/)).toBeVisible();

  await send("device", device("on")); // now opened by its button
  expect(tile("Zone 3").getByText("Started at the controller")).toBeVisible();
  await send("device", device());
  expect(tile("Zone 3").getByText("Off")).toBeVisible();
});

test("real data: a lost connection leaves only stopping", async () => {
  const { server, send, device, drop, visit } = realServer();
  await visit();
  await send("snapshot", { devices: [device("on", new Date(Date.now() + 600_000).toISOString())] });
  await drop();
  expect(screen.getByText(/^Reconnecting… Last updated: Today, /)).toBeVisible();
  expect(tile("Zone 3").getByText("Watering (last known)")).toBeVisible();
  expect(tile("Zone 3").queryByText(/left$/)).toBeNull();
  expect(button("Start Zone 2")).toHaveAttribute("aria-disabled", "true");
  expect(button("Start Zone 2")).toHaveAccessibleDescription(/once the connection is back/);
  await user.click(button("Start Zone 2"));
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(button("Stop all"));
  expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the server");

  server.down = false;
  server.result = "done";
  await user.click(button("Stop Zone 3"));
  expect(server.posts).toEqual([["/devices/d/zones/3/commands", { action: "off" }]]);
  await pass(2_000);
  await send("snapshot", { devices: [device()] });
  expect(screen.getByText("1/1 online")).toBeVisible();
  expect(button("Start Zone 2")).toHaveAttribute("aria-disabled", "false");
});

test("real data: a hidden tab holds no connection", async () => {
  const { server, send, device, visit } = realServer();
  await visit();
  await send("snapshot", { devices: [] });
  expect(screen.getByRole("heading", { name: "No controller yet" })).toBeVisible();
  const visibility = vi.spyOn(document, "visibilityState", "get");
  const turn = (state: DocumentVisibilityState) =>
    act(async () => {
      visibility.mockReturnValue(state);
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(10);
    });
  await turn("hidden");
  expect(server).toMatchObject({ opened: 1, open: 0 });
  await turn("visible");
  expect(server).toMatchObject({ opened: 2, open: 1 });
  await send("snapshot", { devices: [device()] });
  expect(screen.getByText("1/1 online")).toBeVisible();
  visibility.mockRestore();
});

test("real data: the first load fails, then the dashboard appears by itself", async () => {
  const { server, send, device, visit } = realServer();
  const working = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (server.down && url.endsWith("/auth/refresh")) return new Response(JSON.stringify(session));
    return working(url, init);
  });
  server.down = true;
  await visit();
  expect(screen.getByRole("alert")).toHaveTextContent("Can't load your garden");
  server.down = false;
  await pass(2_000);
  await send("snapshot", { devices: [device()] });
  expect(screen.getByText("1/1 online")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});
