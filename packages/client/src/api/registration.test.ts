import { expect, test, vi } from "vitest";
import { createApi, register, resendCode, verifyEmail } from "..";

function apiAnswering(body: object) {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(JSON.stringify(body)));
  const sent = () => [fetch.mock.calls[0]![0], JSON.parse(fetch.mock.calls[0]![1]!.body as string)];
  return { api: createApi({ baseUrl: "https://api.test", client: "mobile", fetch: fetch as typeof globalThis.fetch }), sent };
}

test("register", async () => {
  const { api, sent } = apiAnswering({ verification_token: "T", email: "ana@x.com", code_sent: false, expires_in_seconds: 600 });
  const input = { name: "Ana", email: "Ana@x.com", password: "long enough" };
  await expect(register(api, input)).resolves.toEqual({ verificationToken: "T", email: "ana@x.com", codeSent: false });
  expect(sent()).toEqual(["https://api.test/api/v1/auth/register", input]);
});

test("verify", async () => {
  const user = { id: "u", name: "Ana", email: "ana@x.com" };
  const account = { id: "a", name: "Ana", role: "OWNER" };
  const { api, sent } = apiAnswering({ access_token: "A", refresh_token: "R", expires_in_seconds: 900, user, account });
  await expect(verifyEmail(api, "T", "012345")).resolves.toEqual({ accessToken: "A", refreshToken: "R", expiresInSeconds: 900, user, account });
  expect(sent()).toEqual(["https://api.test/api/v1/auth/verify", { verification_token: "T", code: "012345" }]);
});

test("resend", async () => {
  const { api, sent } = apiAnswering({ code_sent: true, expires_in_seconds: 600 });
  await expect(resendCode(api, "T")).resolves.toEqual({ codeSent: true });
  expect(sent()).toEqual(["https://api.test/api/v1/auth/resend", { verification_token: "T" }]);
});
