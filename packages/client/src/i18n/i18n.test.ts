import { expect, test } from "vitest";
import { createI18n, resources } from ".";

function keys(value: object, prefix = ""): string[] {
  return Object.entries(value).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

test("every language has the same keys, none empty", () => {
  for (const [language, { translation }] of Object.entries(resources)) {
    expect(keys(translation).sort(), language).toEqual(keys(resources.en.translation).sort());
    expect(JSON.stringify(translation), language).not.toContain('""');
  }
});

test("a missing key throws in tests", () => {
  const { t } = createI18n({ strict: true });
  expect(t("connection.retry")).toBe("Try again");
  // @ts-expect-error an unknown key is a type error too
  expect(() => t("connection.nope")).toThrow("Missing translation: connection.nope");
});
