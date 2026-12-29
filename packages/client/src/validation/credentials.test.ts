import { expect, test } from "vitest";
import { checkEmail, checkPassword } from "./credentials";

// The same cases as validation_test.go.
test.each([" Ana.Pop@Example.COM ", "a+b@x.co"])("accepts %j", (email) => expect(checkEmail(email)).toBeUndefined());

test.each([
  "", "ana", "ana@", "@x.com", "ana@localhost", "ana@[1.2.3.4]", "a b@x.com", "Ana <ana@x.com>", "ana@x.com, b@x.com",
  "ana@x.com\r\nBcc: b@x.com", "ană@x.com", "a..b@x.com", "a@x..com", `${"a".repeat(250)}@x.com`,
])("refuses %j", (email) => expect(checkEmail(email)).toBe("invalid_email"));

test.each([
  ["12345678", undefined],
  ["ș".repeat(8), undefined],
  ["a".repeat(72), undefined],
  ["1234567", "password_too_short"],
  ["😀".repeat(7), "password_too_short"],
  ["a".repeat(73), "password_too_long"],
  ["ș".repeat(37), "password_too_long"],
  ["ANA@example.com", "password_is_email"],
])("password %j: %s", (password, problem) => expect(checkPassword(password, " ana@example.com")).toBe(problem));
