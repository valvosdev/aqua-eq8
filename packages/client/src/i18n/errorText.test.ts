import { expect, test } from "vitest";
import { createI18n, errorText } from "..";
import { ApiError } from "../api/error";

const { t } = createI18n({ strict: true });

test.each([
  ["invalid_name", "Enter your name, up to 100 characters."],
  [new ApiError("too_many_codes", 429, { retry_after_seconds: 2401 }), "You've asked for several codes. You can ask again in 41 minutes."],
  [new ApiError("rate_limited", 429, { retry_after_seconds: 5 }), "Too many tries. Try again in 1 minute."],
  [new ApiError("internal_error", 500), "Something went wrong on our side. Try again in a moment."],
  [new ApiError("toString", 400), "Something went wrong on our side. Try again in a moment."],
  [new TypeError("a bug"), "Something went wrong on our side. Try again in a moment."],
])("%s", (error, text) => expect(errorText(t, error)).toBe(text));
