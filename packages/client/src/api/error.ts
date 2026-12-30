/**
 * Any failed call. `code` is what screens act on: the API's own code, or
 * - `unreachable`: no answer at all
 * - `timeout`: no answer in time
 * - `unexpected`: an answer that isn't ours, for example a proxy's error page
 */
export class ApiError extends Error {
  readonly code: string;
  /** HTTP status, 0 when there was no answer. */
  readonly status: number;
  /** Everything else in the error body. */
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: string, status = 0, details: Record<string, unknown> = {}) {
    super(`${code} (${status})`);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }

  /** Seconds until it makes sense to try again, if the API said so. */
  get retryAfterSeconds(): number | undefined {
    const value = this.details.retry_after_seconds;
    return typeof value === "number" ? value : undefined;
  }
}
