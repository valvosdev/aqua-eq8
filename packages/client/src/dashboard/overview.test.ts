import { expect, test } from "vitest";
import { createI18n, describeControllers, describeRun, describeWaterDays, type Controller, type DashboardSnapshot, type Schedule } from "..";

const { t } = createI18n({ strict: true });

test("days as bars, with today last", () => {
  const { total, bars } = describeWaterDays(t, [
    { date: "2027-04-04", seconds: 0 }, // a Sunday
    { date: "2027-04-05", seconds: 4_800 },
    { date: "2027-04-06", seconds: 20 },
  ]);
  expect(total).toBe("1 h 20 min in total");
  expect(bars.map(({ label, minutes, text }) => [label, minutes, text])).toEqual([
    ["Sun", 0, "Sunday: 0 min"],
    ["Mon", 80, "Monday: 1 h 20 min"],
    ["Today", 1, "Today: less than a minute"],
  ]);
  expect(bars.map(({ height }) => height)).toEqual([0, 1, 20 / 4_800]);
  expect(describeWaterDays(t, [{ date: "2027-04-04", seconds: 0 }])).toMatchObject({ total: "No watering yet", bars: [{ height: 0 }] });
});

test("a coming run says how long it takes, if that is known", () => {
  const run = { slot: 2, scheduleName: "Lawn", startsAt: new Date(Date.now() + 86_400_000).toISOString(), utcOffsetSeconds: 0 };
  const schedule = { slot: 2, pauseSeconds: 60, steps: [{ zoneNumber: 2, seconds: 600 }, { zoneNumber: 3, seconds: 540 }] } as Schedule;
  expect(describeRun(t, run, [schedule])).toEqual({ title: "Lawn", detail: expect.stringMatching(/^Tomorrow, .* · 20 min$/) });
  expect(describeRun(t, run).detail).toMatch(/^Tomorrow, [^·]*$/);
});

test("the controllers of the account", () => {
  const say = (controllers: Partial<Controller>[], live = true) =>
    Object.values(describeControllers(t, { controllers, live, updatedAt: new Date().toISOString() } as DashboardSnapshot));
  const on = { online: true, hasPlans: true };
  expect(say([])).toEqual(["No controllers yet"]);
  expect(say([on, on])).toEqual(["2/2 online", "online"]);
  expect(say([on, { online: false, hasPlans: false }])).toEqual(["1/2 online", "warning"]);
  expect(say([on, { online: false, hasPlans: false }, { online: false, hasPlans: true }])).toEqual(["1/3 online · watering planned", "alarm"]);
  // An older firmware doesn't say it: then neither do we.
  expect(say([{ online: null, hasPlans: true }])).toEqual(["1 controller, not known if online", "unknown"]);
  expect(say([on, { online: null, hasPlans: true }])).toEqual(["1/2 online", "unknown"]);
  expect(say([on], false)).toEqual([expect.stringMatching(/^Reconnecting…/), "unknown"]);
  expect(describeControllers(t, undefined, new Error())).toMatchObject({ tone: "unknown" });
});
