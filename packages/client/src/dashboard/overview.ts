import type { TFunction } from "i18next";
import { totalSeconds } from "../schedules/plan";
import { formatDuration } from "./describeActivity";
import type { DashboardSnapshot, NextRun, Schedule, WaterDay } from "./source";
import { formatControllerWhen, formatWhen } from "./when";

/** "Controller online", or what else is known about it. */
export function describeConnection(t: TFunction, { device, live, updatedAt }: DashboardSnapshot): string {
  if (device?.online === false) return t("dashboard.offline");
  if (!live) return t("dashboard.stale", { when: formatWhen(t, updatedAt) });
  return t(device?.online ? "dashboard.online" : "dashboard.live");
}

/**
 * `online`: all are. `warning`: one isn't. `alarm`: one isn't, and it has a schedule that is going to start.
 * `unknown`: nobody can tell at the moment.
 */
export type ControllersTone = "online" | "warning" | "alarm" | "unknown";

/** "1/2 online" for the bar at the top, and how serious that is. No tone: there is nothing to judge. */
export function describeControllers(t: TFunction, snapshot?: DashboardSnapshot, error?: unknown): { text: string; tone?: ControllersTone } {
  if (error) return { text: t("controllers.failed"), tone: "unknown" };
  if (!snapshot) return { text: t("dashboard.loading") };
  const { controllers, live, updatedAt } = snapshot;
  if (controllers.length === 0) return { text: t("controllers.none") };
  if (!live) return { text: t("dashboard.stale", { when: formatWhen(t, updatedAt) }), tone: "unknown" };
  if (controllers.every(({ online }) => online === null)) return { text: t("controllers.unknown", { count: controllers.length }), tone: "unknown" };
  const text = t("controllers.online", { online: controllers.filter(({ online }) => online).length, all: controllers.length });
  const offline = controllers.filter(({ online }) => online === false);
  if (offline.some((each) => each.hasPlans)) return { text: t("controllers.planned", { text }), tone: "alarm" };
  if (offline.length > 0) return { text, tone: "warning" };
  return { text, tone: controllers.some(({ online }) => online === null) ? "unknown" : "online" };
}

/** A coming run as two lines: "Morning lawns" and "Tomorrow, 06:00 · 35 min". */
export function describeRun(t: TFunction, run: NextRun, schedules: Schedule[] = []) {
  const when = formatControllerWhen(t, run.startsAt, run.utcOffsetSeconds);
  const schedule = schedules.find(({ slot }) => slot === run.slot);
  return {
    title: run.scheduleName,
    detail: schedule ? t("dashboard.runDetail", { when, duration: formatDuration(t, totalSeconds(schedule) * 1000) }) : when,
  };
}

export interface WaterBar {
  date: string;
  /** "Mon", or "Today". */
  label: string;
  minutes: number;
  /** 0 to 1, where 1 is the day with the most water. */
  height: number;
  /** For screen readers: "Monday: 20 min". */
  text: string;
}

/** The bars of the last days, and "2 h 13 min in total". Nothing watered is a total too. */
export function describeWaterDays(t: TFunction, days: WaterDay[]): { total: string; bars: WaterBar[] } {
  const most = Math.max(...days.map(({ seconds }) => seconds), 1);
  const sum = days.reduce((all, { seconds }) => all + seconds, 0);
  return {
    total: sum > 0 ? t("schedules.total", { duration: formatDuration(t, sum * 1000) }) : t("dashboard.noWater"),
    bars: days.map(({ date, seconds }, i) => {
      const weekday = String(new Date(`${date}T12:00:00Z`).getUTCDay() || 7) as "1";
      const isToday = i === days.length - 1;
      return {
        date,
        label: isToday ? t("dashboard.today") : t(`days.short.${weekday}`),
        minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0,
        height: seconds / most,
        text: t("dashboard.waterDay", {
          day: isToday ? t("dashboard.today") : t(`days.long.${weekday}`),
          duration: seconds > 0 ? formatDuration(t, seconds * 1000) : t("activity.minutes", { minutes: 0 }),
        }),
      };
    }),
  };
}
