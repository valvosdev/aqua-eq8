import type { TFunction } from "i18next";
import type { Activity } from "./source";
import { formatWhen } from "./when";

/** An entry of the recent activity, as two lines: "Roses watered for 10 min" and "Today, 10:31 · You". */
export function describeActivity(t: TFunction, run: Activity, zone: string, myId: string | undefined) {
  const source = run.user ? (run.user.id === myId ? t("activity.you") : run.user.name) : t(`activity.source.${run.source}`);
  const detail = t("activity.detail", { when: formatWhen(t, run.startedAt), source });
  if (!run.endedAt) return { title: t("activity.on", { zone }), detail };
  return { title: t("activity.watered", { zone, duration: formatDuration(t, Date.parse(run.endedAt) - Date.parse(run.startedAt)) }), detail };
}

/** "10 min", "1 h 5 min". */
export function formatDuration(t: TFunction, ms: number): string {
  if (ms < 60_000) return t("activity.short");
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return t("activity.minutes", { minutes });
  return t("activity.hours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}
