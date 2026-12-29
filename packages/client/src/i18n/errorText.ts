import type { TFunction } from "i18next";
import { ApiError } from "../api/error";
import en from "./en.json";

type Key = keyof typeof en.errors;
type WithoutPlural<K extends string> = K extends `${infer Base}_one` | `${infer Base}_other` ? Base : K;
/** Every error code that has a text. */
export type ErrorCode = WithoutPlural<Key>;

function isErrorCode(code: string): code is ErrorCode {
  return Object.hasOwn(en.errors, code) || Object.hasOwn(en.errors, `${code}_other`);
}

/** What to tell the user about a failed call or a refused field. */
export function errorText(t: TFunction, error: unknown): string {
  const code = typeof error === "string" ? error : error instanceof ApiError ? error.code : "unexpected";
  const seconds = error instanceof ApiError ? error.retryAfterSeconds : undefined;
  return t(`errors.${isErrorCode(code) ? code : "unexpected"}`, { count: Math.max(1, Math.ceil((seconds ?? 60) / 60)) });
}
