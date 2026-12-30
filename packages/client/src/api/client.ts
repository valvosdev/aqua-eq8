import { ApiError } from "./error";

export interface ApiOptions {
  /** Where the API is, such as https://api.example.com. */
  baseUrl: string;
  /** The web app gets its refresh token as a cookie, which needs `web` here. */
  client: "web" | "mobile";
  /** Longer than the 5 seconds the API itself waits for the mail service. */
  timeoutMs?: number;
  fetch?: typeof fetch;
  /** For answers that keep coming, where `fetch` can't read them, as in React Native. */
  streamFetch?: typeof fetch;
}

export type Api = ReturnType<typeof createApi>;

export function createApi({ baseUrl, client, timeoutMs = 10_000, fetch: send = (...args) => fetch(...args), streamFetch = send }: ApiOptions) {
  const root = baseUrl.replace(/\/+$/, "");

  async function request<T>(method: string, path: string, body?: unknown, accessToken?: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = headersFor("application/json", accessToken);
    if (body !== undefined) headers["Content-Type"] = "application/json";

    let response: Response;
    let text: string;
    try {
      response = await send(root + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: client === "web" ? "include" : "omit",
        signal: controller.signal,
      });
      text = await response.text(); // within the timeout too
    } catch {
      throw new ApiError(controller.signal.aborted ? "timeout" : "unreachable");
    } finally {
      clearTimeout(timer);
    }

    if (response.ok && text === "") return undefined as T;
    const data = parseObject(text);
    if (response.ok && data) return data as T;
    throw failure(response, data);
  }

  /** Resolves with the open answer once it has begun. `signal` ends it, before and after. */
  async function open(path: string, signal: AbortSignal, accessToken?: string): Promise<ReadableStream<Uint8Array>> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, timeoutMs);
    try {
      const response = await streamFetch(root + path, {
        method: "GET",
        headers: headersFor("text/event-stream", accessToken),
        credentials: client === "web" ? "include" : "omit",
        signal: controller.signal,
      });
      if (!response.ok) throw failure(response, parseObject(await response.text()));
      if (!response.body || !response.headers.get("Content-Type")?.startsWith("text/event-stream")) {
        abort();
        throw new ApiError("unexpected", response.status);
      }
      return response.body;
    } catch (error) {
      signal.removeEventListener("abort", abort);
      if (error instanceof ApiError) throw error;
      throw new ApiError(controller.signal.aborted && !signal.aborted ? "timeout" : "unreachable");
    } finally {
      clearTimeout(timer);
    }
  }

  function headersFor(accept: string, accessToken?: string) {
    const headers: Record<string, string> = { Accept: accept };
    if (client === "web") headers["X-Client"] = "web";
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    return headers;
  }

  return {
    client,
    /** Any call. Signed-in ones go through the SessionManager, which knows the access token. */
    request,
    /** A stream of events. Signed-in ones go through the SessionManager too. */
    open,
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
    /** Resolves when the API answers. */
    health: async () => {
      await request("GET", "/health");
    },
  };
}

function failure(response: Response, data: Record<string, unknown> | undefined) {
  if (response.ok || typeof data?.code !== "string") return new ApiError("unexpected", response.status);
  const { code, error: _message, ...details } = data;
  return new ApiError(code as string, response.status, details);
}

function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}
