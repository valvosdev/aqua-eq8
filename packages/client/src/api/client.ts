import { ApiError } from "./error";

export interface ApiOptions {
  /** Where the API is, such as https://api.example.com. */
  baseUrl: string;
  /** The web app gets its refresh token as a cookie, which needs `web` here. */
  client: "web" | "mobile";
  /** Longer than the 5 seconds the API itself waits for the mail service. */
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export type Api = ReturnType<typeof createApi>;

export function createApi({ baseUrl, client, timeoutMs = 10_000, fetch: send = (...args) => fetch(...args) }: ApiOptions) {
  const root = baseUrl.replace(/\/+$/, "");

  async function request<T>(method: string, path: string, body?: unknown, accessToken?: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (client === "web") headers["X-Client"] = "web";
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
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
    if (!response.ok && typeof data?.code === "string") {
      const { code, error: _message, ...details } = data;
      throw new ApiError(code as string, response.status, details);
    }
    throw new ApiError("unexpected", response.status);
  }

  return {
    client,
    /** Any call. Signed-in ones go through the SessionManager, which knows the access token. */
    request,
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
    /** Resolves when the API answers. */
    health: async () => {
      await request("GET", "/health");
    },
  };
}

function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}
