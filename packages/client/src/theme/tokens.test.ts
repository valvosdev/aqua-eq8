import { expect, test } from "vitest";
import { colors, type Colors } from "./tokens";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

const readable: [keyof Colors, keyof Colors][] = [
  ...(["text", "textMuted", "primary", "water", "danger"] as const).flatMap(
    (c) => [[c, "background"], [c, "surface"], [c, "soft"]] as [keyof Colors, keyof Colors][],
  ),
  ...(["text", "textMuted", "water", "danger"] as const).map((c) => [c, "waterSoft"] as [keyof Colors, keyof Colors]),
  ["onPrimary", "primary"],
  ["onDanger", "danger"],
  ["onMenu", "menu"],
  ["onMenuActive", "menuActive"],
];

test("contrast of the calculation itself", () => expect(contrast("#000000", "#ffffff")).toBeCloseTo(21));

for (const scheme of ["light", "dark"] as const) {
  test.each(readable)(`${scheme}: %s on %s is readable`, (text, background) => {
    expect(contrast(colors[scheme][text], colors[scheme][background])).toBeGreaterThanOrEqual(4.5);
  });
}

/** What isn't text but has to be found, such as the border of a field. */
for (const scheme of ["light", "dark"] as const) {
  test.each([["fieldBorder", "background"], ["fieldBorder", "surface"], ["online", "background"], ["warningEdge", "background"], ["alarm", "background"], ["menuActive", "menu"], ["water", "surface"]] as const)(`${scheme}: %s on %s is visible`, (line, background) => {
    expect(contrast(colors[scheme][line], colors[scheme][background])).toBeGreaterThanOrEqual(3);
  });
}
