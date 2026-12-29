import { expect, test } from "vitest";
import { createI18n, formatWhen } from "..";

const { t } = createI18n({ strict: true });
const now = new Date(2027, 4, 1, 23, 30);
const when = (...date: [number, number, number, number, number]) => formatWhen(t, new Date(...date).toISOString(), now);

test("days are calendar days, not 24 hours", () => {
  expect(when(2027, 4, 1, 0, 5)).toMatch(/^Today, .*05/);
  expect(when(2027, 4, 2, 6, 0)).toMatch(/^Tomorrow, .*00/);
  expect(when(2027, 3, 30, 23, 45)).toMatch(/^Yesterday, .*45/);
  expect(when(2027, 3, 28, 6, 0)).toMatch(/28.*, .*00/);
});
