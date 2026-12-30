import { expect, test } from "vitest";
import { createI18n } from "../i18n";
import { formatTimeLeft, stateIcon, statusText, zoneIcon } from "./zoneLook";

const { t } = createI18n({ strict: true });

test.each([
  ["Front lawn", "grass"], ["Roses", "flower"], ["Vegetables", "vegetables"], ["Fruit trees", "tree"], ["Hedge", "tree"],
  ["Raised bed", "flower"], ["Herbs", "sprout"], ["Zone 4", "sprout"], ["Bedroom window", "sprout"],
])("%s gets the picture %s", (name, icon) => expect(zoneIcon({ name, isMaster: false })).toBe(icon));

test("the master valve looks and reads like one", () => {
  expect(zoneIcon({ name: "Front lawn", isMaster: true })).toBe("valve");
  expect(statusText(t, { status: "on", isMaster: true })).toBe("Open");
  expect(statusText(t, { status: "on", isMaster: false })).toBe("Watering");
});

test("states", () =>
  expect((["on", "off", "waiting", "starting", "stopping", "unknown"] as const).map((status) => stateIcon({ status }))).toEqual([
    "water", "off", "wait", "wait", "wait", "unknown",
  ]));

test.each([[720, "12 min left"], [661, "12 min left"], [61, "2 min left"], [60, "60 s left"], [0, "0 s left"]])("%i s: %s", (s, text) =>
  expect(formatTimeLeft(t, s)).toBe(text),
);
