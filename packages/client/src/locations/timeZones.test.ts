import { expect, test } from "vitest";
import { findTimeZones, groupTimeZones, ownTimeZone, showTimeZone } from "./timeZones";

const ZONES = ["Africa/Lagos", "America/Argentina/Buenos_Aires", "America/New_York", "Asia/Yakutsk", "Europe/Chisinau", "Europe/London", "UTC"];

test("time zones are found by any part of their name", () => {
  expect(findTimeZones(ZONES, "new york")).toEqual(["America/New_York"]);
  expect(findTimeZones(ZONES, " LONDON ")).toEqual(["Europe/London"]);
  expect(findTimeZones(ZONES, "europe/ch")).toEqual(["Europe/Chisinau"]);
  expect(findTimeZones(ZONES, "buenos aires")).toEqual(["America/Argentina/Buenos_Aires"]);
  expect(findTimeZones(ZONES, "  ")).toEqual([]);
  expect(findTimeZones(ZONES, "atlantis")).toEqual([]);
  expect(findTimeZones(ZONES, "a", 3)).toHaveLength(3);
});

test("a city that begins with the words comes first", () => {
  expect(findTimeZones(["Asia/Colombo", "Europe/Lom", "Europe/London"], "lo")[0]).not.toBe("Asia/Colombo");
});

test("time zones are shown without underscores, by region", () => {
  expect(showTimeZone("America/Argentina/Buenos_Aires")).toBe("America/Argentina/Buenos Aires");
  expect(groupTimeZones(ZONES).map(([region, names]) => [region, names.length])).toEqual([["Africa", 1], ["America", 2], ["Asia", 1], ["Europe", 2], ["UTC", 1]]);
});

test("a phone's time zone that the server doesn't know isn't suggested", () => {
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  expect(ownTimeZone([own])).toBe(own);
  expect(ownTimeZone(["Mars/Base"])).toBe("");
});
