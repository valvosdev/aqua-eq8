import { expect, test, vi } from "vitest";
import { createApi } from "./client";

const answer = (status: number, body: string) => vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(body || null, { status }));
const api = (fetch: unknown, extra = {}) =>
  createApi({ baseUrl: "https://api.test/", client: "mobile", fetch: fetch as typeof globalThis.fetch, ...extra });

test("sends JSON to the API's address", async () => {
  const fetch = answer(201, '{"email":"ana@example.com"}');
  await expect(api(fetch).post("/api/v1/x", { a: 1 })).resolves.toEqual({ email: "ana@example.com" });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe("https://api.test/api/v1/x");
  expect(init).toMatchObject({ method: "POST", body: '{"a":1}', credentials: "omit" });
  expect(init!.headers).toEqual({ Accept: "application/json", "Content-Type": "application/json" });
});

test("the web app identifies itself and sends its cookie", async () => {
  const fetch = answer(200, "{}");
  await api(fetch, { client: "web" }).get("/x");
  expect(fetch.mock.calls[0]![1]).toMatchObject({ credentials: "include", headers: { "X-Client": "web" } });
});

test("an answer without a body", async () => {
  await expect(api(answer(204, "")).post("/x")).resolves.toBeUndefined();
});

test("the API's errors keep code, status and details", async () => {
  const fetch = answer(429, '{"error":"Too many","code":"too_many_codes","retry_after_seconds":90}');
  await expect(api(fetch).get("/x")).rejects.toMatchObject({
    code: "too_many_codes", status: 429, retryAfterSeconds: 90, details: { retry_after_seconds: 90 },
  });
});

test.each([[502, "<html>Bad gateway</html>"], [200, "<html>Sign in to the Wi-Fi</html>"], [500, '{"message":"x"}'], [500, "null"], [502, ""]])(
  "an answer that isn't from our API: %i %s",
  async (status, body) => {
    await expect(api(answer(status, body)).health()).rejects.toMatchObject({ code: "unexpected", status });
  },
);

test("no connection", async () => {
  const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  await expect(api(fetch).health()).rejects.toMatchObject({ code: "unreachable", status: 0 });
});

test("no answer in time", async () => {
  const fetch = (_: unknown, init: RequestInit) =>
    new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
  await expect(api(fetch, { timeoutMs: 10 }).health()).rejects.toMatchObject({ code: "timeout" });
});
