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

async function open(state?: string) {
  window.history.replaceState(null, "", "/dashboard");
  render(<App />);
  await screen.findByRole("heading", { name: "Your garden" });
  if (state) await user.selectOptions(screen.getByLabelText("Demo state"), state);
  await pass(450);
}

test("at a glance", async () => {
  await open();
  expect(screen.getByText("Demo data")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Home garden" })).toBeVisible();
  expect(screen.getByText("Online")).toBeVisible();
  expect(screen.getAllByText("Off")).toHaveLength(8);
  expect(screen.getByText(/^Tomorrow, /)).toBeVisible();
  expect(screen.getByText("Roses turned off")).toBeVisible();
  expect(tile("Master valve").getByText("Master")).toBeVisible();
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
  expect(tile("Master valve").getByText("On")).toBeVisible();
  await pass(5_100);
  expect(tile("Roses").getByText("On")).toBeVisible();
  expect(tile("Roses").getByText(/^(20:00|19:5\d) left$/)).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Roses: On");
  expect(screen.getAllByText("Roses turned on")).toHaveLength(2); // one from the demo's past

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
  expect(tile("Roses").getByText("On")).toBeVisible();
  await pass(300_000);
  expect(tile("Roses").getByText("Off")).toBeVisible();
  expect(screen.getAllByText("Roses turned off")).toHaveLength(2);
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
  expect(tile("Front lawn").getByText("On")).toBeVisible();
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
  expect(tile("Front lawn").getByText("On (last known)")).toBeVisible();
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
