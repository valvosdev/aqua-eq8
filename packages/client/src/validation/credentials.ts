// The same rules as api/internal/usecases/authentication/validation.go. The codes are the API's own, so one text serves both.

export type EmailProblem = "invalid_email";
export type PasswordProblem = "password_too_short" | "password_too_long" | "password_is_email";

const MAX_EMAIL_LENGTH = 254;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;

const ATOM = "[a-z0-9!#$%&'*+/=?^_`{|}~-]+";
const EMAIL = new RegExp(`^${ATOM}(\\.${ATOM})*@${ATOM}(\\.${ATOM})+$`);

/** The spelling under which the API stores an address. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function checkEmail(email: string): EmailProblem | undefined {
  const value = normalizeEmail(email);
  return value.length <= MAX_EMAIL_LENGTH && EMAIL.test(value) ? undefined : "invalid_email";
}

export function checkPassword(password: string, email: string): PasswordProblem | undefined {
  const characters = Array.from(password);
  if (characters.length < MIN_PASSWORD_LENGTH) return "password_too_short";
  if (characters.reduce((sum, c) => sum + utf8Length(c), 0) > MAX_PASSWORD_BYTES) return "password_too_long";
  if (normalizeEmail(password) === normalizeEmail(email)) return "password_is_email";
  return undefined;
}

function utf8Length(character: string): number {
  const point = character.codePointAt(0) ?? 0;
  if (point < 0x80) return 1;
  if (point < 0x800) return 2;
  return point < 0x10000 ? 3 : 4;
}

export type NameProblem = "invalid_name";
/** `code_incomplete` is ours: the API is only asked about six digits. */
export type CodeProblem = "code_incomplete";

const MAX_NAME_LENGTH = 100;
const CODE_LENGTH = 6;

export function checkName(name: string): NameProblem | undefined {
  const characters = Array.from(name.trim());
  const isControl = (c: string) => c < " " || (c >= "\u007f" && c <= "\u009f");
  return characters.length > 0 && characters.length <= MAX_NAME_LENGTH && !characters.some(isControl) ? undefined : "invalid_name";
}

/** The digits of what was typed or pasted, so that "123 456" works too. */
export function cleanCode(input: string): string {
  return input.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

export function checkCode(code: string): CodeProblem | undefined {
  return code.length === CODE_LENGTH ? undefined : "code_incomplete";
}
