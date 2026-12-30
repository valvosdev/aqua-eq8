import { expect, test } from "vitest";
import { checkCode, checkEmail, checkName, checkPassword, cleanCode } from "./credentials";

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

test.each(["Ana", "  Ana Pop ", "李", "ș".repeat(100)])("accepts the name %j", (name) => expect(checkName(name)).toBeUndefined());
test.each(["", "   ", "Ana\nPop", "Ana\u0085Pop", "a".repeat(101)])("refuses the name %j", (name) => expect(checkName(name)).toBe("invalid_name"));

test.each([["123456", "123456"], [" 123 456\n", "123456"], ["12-34", "1234"], ["1234567", "123456"], ["abc", ""]])(
  "the code in %j is %j",
  (input, code) => expect(cleanCode(input)).toBe(code),
);
test("a code has six digits", () => {
  expect(checkCode("012345")).toBeUndefined();
  expect(checkCode("01234")).toBe("code_incomplete");
});
