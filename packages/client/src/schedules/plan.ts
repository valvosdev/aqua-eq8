import type { TFunction } from "i18next";
import { formatDuration } from "../dashboard/describeActivity";
import type { NextRun, Plan, Schedule, Zone } from "../dashboard/source";
import { formatClock } from "../dashboard/when";

// The same limits as api/internal/domain/device/schedule.go.
export const MAX_STEPS = 8;
export const MAX_PAUSE_SECONDS = 3600;
export const MAX_NAME_BYTES = 31;
export const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
export type Weekday = (typeof WEEK)[number];

const DAY = 86_400;
/** After this long, a controller that hasn't confirmed a schedule is probably off. */
export const UNCONFIRMED_MS = 120_000;

/** What an empty slot holds. */
export const EMPTY_PLAN: Plan = { name: "", isActive: false, startTime: null, days: [...WEEK], pauseSeconds: 0, steps: [] };

/** Whether anything is going to start. Without `nextRuns`, because the controller hasn't confirmed them, the schedules themselves say it. */
export const hasPlans = ({ nextRuns, schedules = [] }: { nextRuns?: NextRun[]; schedules?: Schedule[] }) =>
  nextRuns ? nextRuns.length > 0 : schedules.some((plan) => plan.isActive && plan.startTime !== null && isSetUp(plan));

export const isSetUp = ({ steps }: Plan) => steps.length > 0;

export function samePlan(a: Plan, b: Plan): boolean {
  const content = (p: Plan) =>
    JSON.stringify([p.name, p.isActive, p.startTime, p.startTime && p.days, p.pauseSeconds, p.steps.map((s) => [s.zoneNumber, s.seconds])]);
  return content(a) === content(b);
}

/** From the first zone's opening to the last one's closing. */
export function totalSeconds({ steps, pauseSeconds }: Pick<Plan, "steps" | "pauseSeconds">): number {
  return steps.reduce((sum, { seconds }) => sum + seconds, 0) + pauseSeconds * Math.max(0, steps.length - 1);
}

export function describeDays(t: TFunction, days: number[]): string {
  const key = [...days].sort().join("");
  if (key === "1234567") return t("schedules.everyDay");
  if (key === "12345") return t("schedules.weekdays");
  if (key === "67") return t("schedules.weekends");
  return WEEK.filter((day) => days.includes(day))
    .map((day) => t(`days.short.${day}`))
    .join(", ");
}

/** "Weekdays at 06:30", "Front lawn 20 min, Roses 10 min" and "30 min in total". */
export function describePlan(t: TFunction, plan: Plan, zones: Zone[]) {
  return {
    when: plan.startTime ? t("schedules.when", { days: describeDays(t, plan.days), time: formatClock(plan.startTime) }) : t("schedules.byButton"),
    zones: plan.steps
      .map(({ zoneNumber, seconds }) => t("schedules.step", { zone: zoneName(t, zones, zoneNumber), duration: formatDuration(t, seconds * 1000) }))
      .join(", "),
    total: t("schedules.total", { duration: formatDuration(t, totalSeconds(plan) * 1000) }),
  };
}

export function zoneName(t: TFunction, zones: Zone[], number: number): string {
  return zones.find((zone) => zone.number === number)?.name ?? t("zone.number", { number });
}

export interface Overlap {
  other: Schedule;
  /** Which of the two the controller skips. */
  skipped: "this" | "other";
}

/** The controller runs one schedule at a time and skips one that is due meanwhile. */
export function findOverlap(plan: Plan, slot: number, all: Schedule[]): Overlap | undefined {
  const mine = starts(plan);
  let found: Overlap | undefined;
  for (const other of all) {
    if (other.slot === slot) continue;
    const theirs = starts(other);
    for (const a of mine) {
      for (const b of theirs) {
        const ahead = (a - b + 7 * DAY) % (7 * DAY); // how long after the other this one starts
        const behind = (7 * DAY - ahead) % (7 * DAY);
        const together = ahead === 0;
        if (together ? other.slot < slot : ahead < totalSeconds(other)) return { other, skipped: "this" };
        if (together || behind < totalSeconds(plan)) found ??= { other, skipped: "other" };
      }
    }
  }
  return found;
}

/** Seconds after the start of the week. */
function starts({ isActive, startTime, days, steps }: Plan): number[] {
  if (!isActive || !startTime || steps.length === 0) return [];
  const [hours = 0, minutes = 0] = startTime.split(":").map(Number);
  return days.map((day) => (day - 1) * DAY + hours * 3600 + minutes * 60);
}
