import type { TFunction } from "i18next";

/** The same on the controller's clock, which may be in another time zone than the phone or browser. */
export function formatControllerWhen(t: TFunction, iso: string, utcOffsetSeconds: number, now = new Date()): string {
  // Moves the moment, so that the local clock shows what the controller's does.
  const move = (date: Date) => {
    const there = new Date(date.getTime() + utcOffsetSeconds * 1000);
    return new Date(there.getUTCFullYear(), there.getUTCMonth(), there.getUTCDate(), there.getUTCHours(), there.getUTCMinutes());
  };
  return formatWhen(t, move(new Date(iso)).toISOString(), move(now));
}

/** The controller's clock shows another time than this phone's or browser's. */
export const isElsewhere = ({ startsAt, utcOffsetSeconds }: { startsAt: string; utcOffsetSeconds: number }) =>
  utcOffsetSeconds !== -new Date(startsAt).getTimezoneOffset() * 60;

/** "06:30", in the 12 or 24-hour style of the phone or browser. */
export function formatClock(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(2027, 0, 1, hours, minutes).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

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
