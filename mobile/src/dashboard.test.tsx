import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";
import { AccessibilityInfo, AppState } from "react-native";

const mockStream = jest.fn();
jest.mock("expo/fetch", () => ({ fetch: (...args: unknown[]) => mockStream(...args) }));

const session = {
  access_token: "A", refresh_token: "R1", expires_in_seconds: 900,
  user: { id: "u", name: "Ana Pop", email: "ana@example.com" }, account: { id: "a", name: "Ana Pop", role: "OWNER" },
};
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.press(button(name));
const slow = { timeout: 7_000 }; // the demo's own delays: fake timers make these tests hang

beforeAll(async () => {
  await SecureStore.setItemAsync("aqua.refreshToken", "R0");
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(session))) as unknown as typeof fetch;
});

beforeEach(() => mockStream.mockReset().mockRejectedValue(new TypeError("no network")));

async function open(mode = "Normal") {
  await renderRouter("./src/app", { initialUrl: "/dashboard" });
  await screen.findByRole("header", { name: "Home" });
  if (mode) await press(mode);
}

test("at a glance, then a zone starts and everything stops", async () => {
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
  await open();
  expect(screen.getAllByTestId("placeholder", { includeHiddenElements: true })).toHaveLength(8);
  expect(await screen.findByText("1/1 online")).toBeTruthy();
  expect(screen.getByText("Demo data")).toBeTruthy();
  expect(screen.getByTestId("dot-online")).toBeTruthy();
  expect(screen.getAllByText("Off")).toHaveLength(8);
  expect(screen.getByRole("header", { name: "Coming up" })).toBeTruthy();
  expect(screen.getByText(/^Tomorrow, .* · 35 min$/)).toBeTruthy();
  expect(screen.getByRole("image", { name: /^\w+day: 35 min\. .* Today: / })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Start Master valve" })).toBeNull();

  await press("Start Roses");
  expect(screen.getByRole("radio", { name: "10 min" })).toBeChecked();
  await fireEvent.press(screen.getByRole("radio", { name: "20 min" }));
  await press("Start watering");
  expect(await screen.findByText("Starting…")).toBeTruthy();
  expect(await screen.findByText("Opening master valve")).toBeTruthy();
  expect(await screen.findByText(/^20 min left$/, undefined, slow)).toBeTruthy();
  expect(said).toHaveBeenCalledWith("Roses: Watering");
  await press("Stop all");
  await waitFor(() => expect(screen.getAllByText("Off")).toHaveLength(8));
}, 15_000);

test("no answer: back to the last known state", async () => {
  await open("No answer");
  await fireEvent.press(await screen.findByRole("button", { name: "Stop Front lawn" }));
  expect(screen.getByText("Stopping…")).toBeTruthy();
  expect(await screen.findByText("The controller didn't answer. Try again.", undefined, slow)).toBeTruthy();
  expect(button("Stop Front lawn")).toBeEnabled();
}, 15_000);

test("offline: last known states and no controls", async () => {
  await open("Offline");
  expect(await screen.findByText(/^Last seen: /)).toBeTruthy();
  expect(screen.getByText("0/1 online · watering planned")).toBeTruthy();
  expect(screen.getByTestId("dot-alarm")).toBeTruthy();
  expect(screen.getByText("Watering (last known)")).toBeTruthy();
  expect(screen.getByText("Open (last known)")).toBeTruthy(); // the master
  expect(button("Start Roses")).toBeDisabled();
  expect(button("Stop all")).toBeDisabled();
});

test("empty and error", async () => {
  await open("No controller");
  expect(await screen.findByText("No controller yet")).toBeTruthy();
  expect(screen.getByText("No controllers yet")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Stop all" })).toBeNull();
  await press("Error");
  expect(await screen.findByText("Can't load your garden")).toBeTruthy();
  expect(screen.getByText("Status not known")).toBeTruthy();
  await press("Try again");
  await waitFor(() => expect(screen.queryByText("Can't load your garden")).toBeNull());
  expect(await screen.findByText("Can't load your garden")).toBeTruthy();
});

test("real data: what the controller reports, the background, and a lost connection", async () => {
  const appState = jest.spyOn(AppState, "addEventListener");
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const signals: AbortSignal[] = [];
  mockStream.mockImplementation(async (_url: string, init: RequestInit) => {
    signals.push(init.signal as AbortSignal);
    const body = new ReadableStream<Uint8Array>({ start: (controller) => void (stream = controller) });
    return { ok: true, status: 200, body, headers: new Headers({ "Content-Type": "text/event-stream" }) };
  });
  const send = (state: string, ends_at: string | null) => {
    const zones = [1, 2].map((number) => ({
      number, name: `Zone ${number}`, state: number === 2 ? state : "off", is_master: number === 1, ends_at: number === 2 ? ends_at : null, max_seconds: 3600,
    }));
    const now = new Date().toISOString();
    const activity = [{ id: "r", zone_number: 2, source: "controller", user: null, started_at: now, ended_at: state === "on" ? null : now }];
    const devices = [{ id: "d", name: "Back garden", online: true, last_seen_at: new Date().toISOString(), zones, activity }];
    return act(async () => stream.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify({ devices })}\n\n`)));
  };

  await open("");
  await waitFor(() => expect(signals).toHaveLength(1));
  await send("on", new Date(Date.now() + 600_000).toISOString());
  expect(await screen.findByText("1/1 online")).toBeTruthy();
  expect(screen.getByText(/^10 min left$/)).toBeTruthy();
  for (const absent of ["Demo data", "Coming up", "Watering, last 7 days"]) expect(screen.queryByText(absent)).toBeNull();
  expect(screen.getByText("Zone 2 turned on")).toBeTruthy();
  expect(screen.getByText(/^Today, .* · Button or schedule$/)).toBeTruthy();
  await send("on", null);
  expect(await screen.findByText("Started at the controller")).toBeTruthy();

  const turn = (state: "background" | "active") =>
    act(async () => {
      AppState.currentState = state;
      for (const [event, listener] of appState.mock.calls) if (event === "change") listener(state);
    });
  await turn("background");
  expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  await turn("active");
  await waitFor(() => expect(signals).toHaveLength(2));
  expect(screen.getByText(/^Reconnecting… Last updated: Today, /)).toBeTruthy();
  expect(screen.getByText("Watering (last known)")).toBeTruthy();
  expect(button("Stop Zone 2")).toBeEnabled();
  expect(button("Stop all")).toBeEnabled();
  await send("off", null);
  expect(await screen.findByText("1/1 online")).toBeTruthy();
  expect(button("Start Zone 2")).toBeEnabled();
  expect(screen.getByText("Zone 2 watered for less than a minute")).toBeTruthy();
});
