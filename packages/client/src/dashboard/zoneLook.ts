import type { TFunction } from "i18next";
import icons from "../theme/icons.json";
import type { ZoneView } from "./useDashboard";

export { icons };
export type ZoneIcon = keyof typeof icons.zones;
export type StateIcon = keyof typeof icons.states;
export type IconName = ZoneIcon | StateIcon | keyof typeof icons.controls | keyof typeof icons.menu;

/** In this order: "Fruit bushes in the lawn" is about the fruit. */
const WORDS: [RegExp, ZoneIcon][] = [
  [/veg|tomato|potato|carrot|salad|allotment/i, "vegetables"],
  [/tree|orchard|fruit|hedge|bush/i, "tree"],
  [/rose|flower|\bbeds?\b|border|tulip|lavender/i, "flower"],
  [/lawn|grass|turf/i, "grass"],
];

/** A picture that fits the zone's name. Only decoration: the name is always next to it. */
export function zoneIcon({ name, isMaster }: Pick<ZoneView, "name" | "isMaster">): ZoneIcon {
  if (isMaster) return "valve";
  return WORDS.find(([words]) => words.test(name))?.[1] ?? "sprout";
}

export function stateIcon({ status }: Pick<ZoneView, "status">): StateIcon {
  if (status === "on") return "water";
  return status === "off" || status === "unknown" ? status : "wait";
}

/** The master valve lets water through, but waters nothing itself. */
export const statusText = (t: TFunction, { status, isMaster }: Pick<ZoneView, "status" | "isMaster">) =>
  isMaster && status === "on" ? t("zone.masterOpen") : t(`zone.status.${status}`);

/** "12 min left", and seconds during the last minute. */
export const formatTimeLeft = (t: TFunction, seconds: number) =>
  seconds > 60 ? t("zone.minutesLeft", { minutes: Math.ceil(seconds / 60) }) : t("zone.secondsLeft", { seconds });
