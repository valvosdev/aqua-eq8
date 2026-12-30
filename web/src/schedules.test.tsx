import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

let user: ReturnType<typeof userEvent.setup>;
let role: string;
/** What the server holds, and what it was sent. */
let server: { stream?: ReadableStreamDefaultController<Uint8Array>; puts: unknown[][]; refuse?: string; opened: number };

const plan = (slot: number, more: object = {}) => ({
  slot, name: "", is_active: false, start_time: null, days: [1, 2, 3, 4, 5, 6, 7], pause_seconds: 0, steps: [], status: "saved", waiting_since: null, ...more,
});
const lawn = plan(1, { name: "Lawn", is_active: true, start_time: "06:30", days: [1, 5], pause_seconds: 20, steps: [{ zone_number: 2, seconds: 1200 }] });
const garden = (schedules: object[] | undefined, more: object = {}) => ({
  id: "d", name: "Garden", last_seen_at: null, activity: [], schedules, ...more,
  zones: [1, 2, 3].map((number) => ({ number, name: `Zone ${number}`, state: "off", is_master: number === 1, ends_at: null, max_seconds: 3600 })),
});
const all = (first: object = lawn) => [first, plan(2), plan(3), plan(4)];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  localStorage.setItem("aqua.session", "cookie");
  role = "OWNER";
  server = { puts: [], opened: 0 };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url === "/config.json") return json({ apiUrl: "https://api.test" });
    if (url.endsWith("/stream")) {
      server.opened++;
      return new Response(new ReadableStream({ start: (c) => void (server.stream = c) }), { headers: { "Content-Type": "text/event-stream" } });
    }
    if (init?.method === "PATCH") {
      const body = JSON.parse(init.body as string);
      server.puts.push([url.replace("https://api.test/api/v1", ""), body]);
      if (server.refuse) return json({ code: server.refuse, error: "", number: 3 }, 400);
      const renamed = garden(all());
      for (const { number, name } of body.zones) renamed.zones[number - 1]!.name = name || `Zone ${number}`;
      return json(renamed);
    }
    if (init?.method === "PUT") {
      const body = JSON.parse(init.body as string);
      server.puts.push([url.replace("https://api.test/api/v1", ""), body]);
      if (server.refuse) return json({ code: server.refuse, error: "" }, 400);
      return json({ ...body, slot: Number(url.at(-1)), status: "waiting", waiting_since: new Date().toISOString() });
    }
    return json({ access_token: "A", expires_in_seconds: 900, user: { id: "u", name: "Ana", email: "a@example.com" }, account: { id: "a", name: "Ana", role } });
  });
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const button = (name: string) => screen.getByRole("button", { name });
const send = async (event: string, data: object) => {
  await act(async () => server.stream!.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)));
  await pass(10);
};
async function open(path: string, device: object) {
  window.history.replaceState(null, "", path);
  render(<App />);
  await waitFor(() => expect(server.stream).toBeDefined());
  await send("snapshot", { devices: [device] });
}

test("from the dashboard to a new schedule, over one connection", async () => {
  const nextRun = { slot: 1, name: "Lawn", starts_at: new Date(Date.now() + 86_400_000).toISOString(), utc_offset_seconds: -new Date().getTimezoneOffset() * 60 };
  await open("/dashboard", garden(all(), { next_runs: [nextRun] }));
  expect(screen.getByText(/^Tomorrow, .* · 20 min$/)).toBeVisible();
  expect(screen.queryByText(/Controller's time/)).toBeNull();
  await user.click(screen.getByRole("link", { name: "Schedule" }));
  expect(screen.getByRole("heading", { name: "Lawn" })).toBeVisible();
  expect(screen.getByText(/^Mon, Fri at 0?6:30/)).toBeVisible();
  expect(screen.getAllByText("Not set up")).toHaveLength(3);
  await user.click(screen.getByRole("link", { name: "Set up schedule 2" }));

  await user.click(button("Save schedule"));
  expect(screen.getByLabelText("Name")).toHaveFocus();
  expect(screen.getByLabelText("Name")).toHaveAccessibleDescription("Give the schedule a name.");
  expect(screen.getByText("Enter a start time.")).toBeVisible();
  expect(screen.getByText("Add at least one zone.")).toBeVisible();
  expect(server.puts).toEqual([]);

  await user.type(screen.getByLabelText("Name"), "Beds");
  await user.type(screen.getByLabelText("Start time"), "06:40");
  for (const day of ["Saturday", "Sunday"]) await user.click(screen.getByLabelText(day));
  expect(screen.getByText("Weekdays")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add Zone 1" })).toBeNull(); // the master
  await user.click(button("Add Zone 2"));
  await user.click(button("Add Zone 3"));
  await user.click(button("Move Zone 3 up"));
  const minutes = screen.getByLabelText("Minutes for Zone 3");
  await user.clear(minutes);
  await user.type(minutes, "90");
  await user.click(button("Save schedule"));
  expect(minutes).toHaveFocus();
  expect(minutes).toHaveAccessibleDescription("Enter whole minutes, from 1 to 60.");
  await user.clear(minutes);
  await user.type(minutes, "5");
  expect(screen.getByText(/^“Lawn” is still running at 0?6:40.*will be skipped then\.$/)).toBeVisible();
  await user.click(button("Save schedule"));

  expect(server.puts).toEqual([[
    "/devices/d/schedules/2",
    { name: "Beds", is_active: true, start_time: "06:40", days: [1, 2, 3, 4, 5], pause_seconds: 20, steps: [{ zone_number: 3, seconds: 300 }, { zone_number: 2, seconds: 600 }] },
  ]]);
  expect(await screen.findByRole("heading", { name: "Beds" })).toBeVisible(); // before live updates bring it
  expect(screen.getByText("Waiting for the controller")).toBeVisible();
  expect(screen.getByText(/^Will be skipped on some days: “Lawn”/)).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await pass(41_000);
    await send("ping", {}); // keeps the connection
  }
  expect(screen.getByText(/hasn't confirmed this yet/)).toBeVisible();
  await send("device", garden([lawn, { ...(server.puts[0]![1] as object), slot: 2, status: "saved", waiting_since: null }, plan(3), plan(4)]));
  expect(screen.queryByText(/hasn't confirmed this yet/)).toBeNull();
  expect(server.opened).toBe(1); // changing screens doesn't end it
}, 15_000);

test("switching off keeps the content; a refusal changes nothing", async () => {
  await open("/schedules", garden(all()));
  const toggle = screen.getByRole("switch", { name: "Lawn on or off" });
  server.refuse = "invalid_schedule";
  await user.click(toggle);
  expect(await screen.findByRole("alert")).toHaveTextContent("The server didn't accept this schedule.");
  expect(toggle).toBeChecked();
  server.refuse = undefined;
  await user.click(toggle);
  await waitFor(() => expect(toggle).not.toBeChecked());
  expect(screen.queryByRole("alert")).toBeNull();
  expect(server.puts[1]![1]).toMatchObject({ is_active: false, name: "Lawn", steps: [{ zone_number: 2, seconds: 1200 }] });
});

test("clearing asks first, by name", async () => {
  await open("/schedules/1", garden(all()));
  await user.click(button("Clear schedule"));
  const dialog = within(screen.getByRole("dialog", { name: "Clear “Lawn”?" }));
  expect(dialog.getByRole("button", { name: "Keep it" })).toHaveFocus();
  await user.click(dialog.getByRole("button", { name: "Keep it" }));
  expect(server.puts).toEqual([]);
  await user.click(button("Clear schedule"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Clear schedule" }));
  expect(await screen.findAllByText("Not set up")).toHaveLength(4);
  expect(server.puts[0]![1]).toEqual({ name: "", is_active: false, start_time: null, days: [1, 2, 3, 4, 5, 6, 7], pause_seconds: 0, steps: [] });
});

test("the first schedule may do without a time, and what is typed survives news and failures", async () => {
  await open("/schedules/1", garden(all()));
  await user.clear(screen.getByLabelText("Name"));
  await user.type(screen.getByLabelText("Name"), "Front");
  await user.clear(screen.getByLabelText("Start time"));
  await send("device", garden(all()));
  server.refuse = "invalid_schedule";
  await user.click(button("Save schedule"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByLabelText("Name")).toHaveValue("Front");
  server.refuse = undefined;
  await user.click(button("Save schedule"));
  expect(await screen.findByText("Only with the button on the controller")).toBeVisible();
});

test("a viewer only looks", async () => {
  role = "VIEWER";
  await open("/schedules/1", garden(all({ ...lawn, is_active: false })));
  expect(await screen.findByRole("heading", { name: "Schedules" })).toBeVisible(); // not the form
  await waitFor(() => expect(screen.getByText("Switched off")).toBeVisible());
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByRole("link", { name: /^(Change|Set up)/ })).toBeNull();
});

test("a controller that never reported, an old server, and another time zone", async () => {
  const never = all().map((each) => ({ ...each, status: "waiting" }));
  await open("/schedules", garden(never));
  expect(screen.getByText(/hasn't confirmed its schedules yet/)).toBeVisible();
  expect(screen.queryByText("Waiting for the controller")).toBeNull();
  await send("device", garden(undefined));
  expect(screen.getByText(/this server is older than the app/)).toBeVisible();
  await user.click(screen.getByRole("link", { name: "Home" }));
  expect(screen.queryByText(/^Coming up|Nothing scheduled/)).toBeNull();
  const elsewhere = -new Date().getTimezoneOffset() * 60 + 3600;
  await send("device", garden(all(), { next_runs: [{ slot: 1, name: "Lawn", starts_at: new Date().toISOString(), utc_offset_seconds: elsewhere }] }));
  expect(screen.getByText(/Controller's time/)).toBeVisible();
  await send("device", garden(all(), { next_runs: [] }));
  expect(screen.getByText("Nothing scheduled")).toBeVisible();
});

test("renaming zones sends only what changed, and shows it at once", async () => {
  const device = garden(all());
  device.zones[1]!.name = "Roses";
  await open("/garden", device);
  await user.click(screen.getByRole("link", { name: "Rename zones" }));
  expect(screen.getByLabelText("Zone 1")).toHaveAccessibleDescription("Master valve");
  expect(screen.getByLabelText("Zone 2")).toHaveValue("Roses");
  expect(screen.getByLabelText("Zone 3")).toHaveValue("");

  await user.type(screen.getByLabelText("Zone 3"), "x".repeat(41));
  await user.click(button("Save names"));
  expect(screen.getByLabelText("Zone 3")).toHaveFocus();
  expect(screen.getByLabelText("Zone 3")).toHaveAccessibleDescription("Use at most 40 characters.");
  expect(server.puts).toEqual([]);

  await user.clear(screen.getByLabelText("Zone 3"));
  await user.type(screen.getByLabelText("Zone 3"), "Front lawn");
  server.refuse = "invalid_zone_name";
  await user.click(button("Save names"));
  await waitFor(() => expect(screen.getByLabelText("Zone 3")).toHaveAccessibleDescription("Use at most 40 characters."));
  server.refuse = "unexpected";
  await user.click(button("Save names"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByLabelText("Zone 3")).toHaveValue("Front lawn");

  server.refuse = undefined;
  await user.clear(screen.getByLabelText("Zone 2"));
  await user.click(button("Save names"));
  await user.click(await screen.findByRole("link", { name: "Home" }));
  expect(await screen.findByRole("heading", { name: "Front lawn" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Zone 2" })).toBeVisible();
  expect(server.puts.at(-1)).toEqual(["/devices/d/zones", { zones: [{ number: 2, name: "" }, { number: 3, name: "Front lawn" }] }]);

  await user.click(screen.getByRole("link", { name: "Garden" }));
  await user.click(screen.getByRole("link", { name: "Rename zones" }));
  const sent = server.puts.length;
  await user.click(button("Save names"));
  expect(await screen.findByRole("heading", { name: "Garden", level: 1 })).toBeVisible();
  expect(server.puts).toHaveLength(sent); // nothing to change
});

test("a viewer isn't offered to rename zones", async () => {
  role = "VIEWER";
  await open("/garden/zones", garden(all()));
  expect(await screen.findByRole("heading", { name: "Garden", level: 1 })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Rename zones" })).toBeNull();
});
