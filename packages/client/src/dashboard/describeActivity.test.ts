import { expect, test } from "vitest";
import { createI18n, describeActivity, type Activity } from "..";

const { t } = createI18n({ strict: true });
const start = new Date();
const run = (seconds?: number, more: Partial<Activity> = {}): Activity => ({
  id: "r", zoneNumber: 3, source: "app", user: { id: "u", name: "Ana Pop" }, startedAt: start.toISOString(),
  endedAt: seconds === undefined ? null : new Date(start.getTime() + seconds * 1000).toISOString(), ...more,
});

test("how long", () => {
  const title = (seconds?: number) => describeActivity(t, run(seconds), "Roses", "u").title;
  expect(title()).toBe("Roses turned on");
  expect(title(5)).toBe("Roses watered for less than a minute");
  expect(title(601)).toBe("Roses watered for 10 min");
  expect(title(3_599)).toBe("Roses watered for 1 h 0 min");
  expect(title(4_800)).toBe("Roses watered for 1 h 20 min");
});

test("by whom", () => {
  const detail = (more: Partial<Activity>, me = "u") => describeActivity(t, run(60, more), "Roses", me).detail;
  expect(detail({})).toMatch(/^Today, .* · You$/);
  expect(detail({}, "someone else")).toMatch(/ · Ana Pop$/);
  expect(detail({ user: null })).toMatch(/ · App$/);
  expect(detail({ user: null, source: "controller" })).toMatch(/ · Button or schedule$/);
});
