import { expect, test } from "vitest";
import { createI18n, describePlan, findOverlap, formatControllerWhen, formatWhen, totalSeconds, type Schedule } from "..";
import { samePlan } from "./plan";
import { readTime } from "./useScheduleForm";

const { t } = createI18n();
const schedule = (slot: number, startTime: string | null, minutes: number[], more: Partial<Schedule> = {}): Schedule => ({
  slot, name: `S${slot}`, isActive: true, startTime, days: [1, 2, 3, 4, 5, 6, 7], pauseSeconds: 0, status: "saved", waitingSince: null,
  steps: minutes.map((each, i) => ({ zoneNumber: i + 2, seconds: each * 60 })), ...more,
});

test("which schedule is skipped", () => {
  const early = schedule(1, "06:00", [30, 30]);
  const check = (plan: Schedule) => findOverlap(plan, plan.slot, [early, plan])?.skipped;
  expect(check(schedule(2, "06:59", [5]))).toBe("this");
  expect(check(schedule(2, "07:00", [5]))).toBeUndefined();
  expect(check(schedule(2, "05:50", [10]))).toBeUndefined();
  expect(check(schedule(2, "05:50", [11]))).toBe("other");
  expect(check(schedule(2, "06:00", [5]))).toBe("this"); // the lowest number runs
  expect(findOverlap(early, 1, [early, schedule(2, "06:00", [5])])?.skipped).toBe("other");
  expect(check(schedule(2, "06:30", [5], { isActive: false }))).toBeUndefined();
  expect(check(schedule(2, null, [5]))).toBeUndefined();
  expect(findOverlap(early, 1, [early])).toBeUndefined();
  // Over midnight, and from Sunday to Monday.
  const late = schedule(3, "23:50", [20], { days: [7] });
  expect(findOverlap(schedule(4, "00:05", [5], { days: [1] }), 4, [late])?.skipped).toBe("this");
  expect(findOverlap(schedule(4, "00:05", [5], { days: [2] }), 4, [late])).toBeUndefined();
});

test("a pause counts between zones only", () => {
  expect(totalSeconds(schedule(1, null, [1, 1, 1], { pauseSeconds: 20 }))).toBe(220);
  expect(totalSeconds(schedule(1, null, [], { pauseSeconds: 20 }))).toBe(0);
});

test("in words", () => {
  const { when, zones, total } = describePlan(t, schedule(1, "06:30", [10, 65], { days: [6, 7] }), []);
  expect(when).toMatch(/^Weekends at 0?6:30/);
  expect([zones, total]).toEqual(["Zone 2 10 min, Zone 3 1 h 5 min", "1 h 15 min in total"]);
});

test("days don't count without a time", () => {
  expect(samePlan(schedule(1, null, [1]), schedule(1, null, [1], { days: [1] }))).toBe(true);
  expect(samePlan(schedule(1, "06:00", [1]), schedule(1, "06:00", [1], { days: [1] }))).toBe(false);
});

test("times as people type them", () => {
  expect(["6:30", "06.30", "0630", "630", " 23:59 "].map(readTime)).toEqual(["06:30", "06:30", "06:30", "06:30", "23:59"]);
  for (const wrong of ["", "24:00", "6:60", "6", "6:5", "noon"]) expect(readTime(wrong)).toBeUndefined();
});

test("today and tomorrow by the controller's clock", () => {
  const now = new Date("2027-04-02T20:00:00Z");
  // 23:30 in UTC is 09:30 the next day ten hours ahead, where it is already 06:00 that day.
  expect(formatControllerWhen(t, "2027-04-02T23:30:00Z", 36_000, now)).toMatch(/^Today, 0?9:30/);
  const local = -now.getTimezoneOffset() * 60;
  expect(formatControllerWhen(t, "2027-04-02T23:30:00Z", local, now)).toBe(formatWhen(t, "2027-04-02T23:30:00Z", now));
});
