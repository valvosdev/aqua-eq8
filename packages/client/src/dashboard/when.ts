import type { TFunction } from "i18next";

/** "Tomorrow, 06:00", in the time zone and the 12 or 24-hour style of the phone or browser. */
export function formatWhen(t: TFunction, iso: string, now = new Date()): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const midnight = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  // Rounded, because a day with a clock change has 23 or 25 hours.
  const days = Math.round((midnight(date) - midnight(now)) / 86_400_000);
  if (days === 0) return t("when.today", { time });
  if (days === 1) return t("when.tomorrow", { time });
  if (days === -1) return t("when.yesterday", { time });
  return t("when.date", { date: date.toLocaleDateString(undefined, { day: "numeric", month: "short" }), time });
}
