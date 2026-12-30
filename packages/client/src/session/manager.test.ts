import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createApi, createSessionManager, type Session } from "..";

const user = { id: "u", name: "Ana", email: "ana@example.com" };
const account = { id: "a", name: "Ana", role: "OWNER" };

/** A server that knows one session. Every refresh replaces both tokens, as the real one does. */
function world({ stored, client = "mobile" }: { stored?: string; client?: "web" | "mobile" } = {}) {
  const server = { refresh: "R0", access: "A0", up: true, ended: false, conflicts: 0, calls: [] as string[], gate: undefined as Promise<void> | undefined };
  const kept = { token: stored };
  const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });
  const fetch = async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace("/api/v1", "");
    const body = init.body ? JSON.parse(init.body as string) : {};
    server.calls.push(path);
    await server.gate;
    if (!server.up) throw new TypeError("Failed to fetch");
    if (path === "/auth/refresh") {
      if (server.conflicts > 0) {
        server.conflicts--;
        return json(409, { code: "refresh_conflict" });
      }
      if (server.ended || (client === "mobile" && body.refresh_token !== server.refresh)) return json(401, { code: "invalid_session" });
      const n = Number(server.refresh.slice(1)) + 1;
      server.refresh = `R${n}`;
      server.access = `A${n}`;
      return json(200, { access_token: server.access, refresh_token: client === "mobile" ? server.refresh : undefined, expires_in_seconds: 900, user, account });
    }
    if (path === "/auth/logout") {
      server.ended = true;
      return new Response(null, { status: 204 });
    }
    const token = (init.headers as Record<string, string>).Authorization;
    if (server.ended || token !== `Bearer ${server.access}`) return json(401, { code: "unauthorized" });
    return json(200, { ok: path });
  };
  const store = {
    load: async () => kept.token,
    save: async (token: string) => void (kept.token = token),
    clear: async () => void (kept.token = undefined),
  };
  const manager = createSessionManager(createApi({ baseUrl: "https://api.test", client, fetch: fetch as typeof globalThis.fetch }), store);
  const refreshes = () => server.calls.filter((c) => c === "/auth/refresh").length;
  return { server, kept, manager, refreshes };
}
const session: Session = { accessToken: "A0", refreshToken: "R0", expiresInSeconds: 900, user, account };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test("nobody was signed in: the server isn't asked", async () => {
  const { manager, server } = world();
  await manager.restore();
  expect(manager.state()).toEqual({ status: "signedOut" });
  expect(server.calls).toEqual([]);
});

test("a stored session comes back with a new token", async () => {
  const { manager, kept, refreshes } = world({ stored: "R0" });
  expect(manager.state().status).toBe("restoring");
  await Promise.all([manager.restore(), manager.restore()]); // React's strict mode starts twice
  expect(manager.state()).toMatchObject({ status: "signedIn", session: { user } });
  expect(kept.token).toBe("R1");
  expect(refreshes()).toBe(1);
});

test("without the server the session waits, and isn't lost", async () => {
  const { manager, server, kept } = world({ stored: "R0" });
  server.up = false;
  await manager.restore();
  expect(manager.state()).toEqual({ status: "unavailable" });
  expect(kept.token).toBe("R0");
  server.up = true;
  await manager.restore();
  expect(manager.state().status).toBe("signedIn");
});

test("a session the server ended", async () => {
  const { manager, server, kept } = world({ stored: "R0" });
  server.ended = true;
  await manager.restore();
  expect(manager.state()).toEqual({ status: "signedOut", because: "ended" });
  expect(kept.token).toBeUndefined();
});

test("an expired access token is replaced unnoticed, once for all calls", async () => {
  const { manager, refreshes } = world();
  await manager.signIn(session);
  vi.advanceTimersByTime(14.6 * 60_000);
  const answers = await Promise.all(["/a", "/b", "/c"].map((p) => manager.request("GET", p)));
  expect(answers).toEqual([{ ok: "/a" }, { ok: "/b" }, { ok: "/c" }]);
  expect(refreshes()).toBe(1);
});

test("a refused access token is replaced, once for all calls", async () => {
  const { manager, server, refreshes } = world();
  await manager.signIn(session);
  server.access = "changed";
  await expect(Promise.all(["/a", "/b", "/c"].map((p) => manager.request("GET", p)))).resolves.toHaveLength(3);
  expect(refreshes()).toBe(1);
});

test("a call after the session ended signs out", async () => {
  const { manager, server } = world();
  await manager.signIn(session);
  server.ended = true;
  await expect(manager.request("GET", "/a")).rejects.toMatchObject({ code: "invalid_session" });
  expect(manager.state()).toEqual({ status: "signedOut", because: "ended" });
  await expect(manager.request("GET", "/a")).rejects.toMatchObject({ code: "invalid_session" });
});

test("no connection during a call or a refresh doesn't sign out", async () => {
  const { manager, server } = world();
  await manager.signIn(session);
  server.up = false;
  await expect(manager.request("GET", "/a")).rejects.toMatchObject({ code: "unreachable" });
  vi.advanceTimersByTime(20 * 60_000);
  await expect(manager.request("GET", "/a")).rejects.toMatchObject({ code: "unreachable" });
  server.up = true;
  await expect(manager.request("GET", "/a")).resolves.toEqual({ ok: "/a" });
});

test("another tab refreshed first", async () => {
  const { manager, server, refreshes } = world({ stored: "cookie", client: "web" });
  server.conflicts = 2;
  const done = manager.restore();
  await vi.runAllTimersAsync();
  await done;
  expect(manager.state().status).toBe("signedIn");
  expect(refreshes()).toBe(3);
});

test("conflicts that don't stop leave the session alone", async () => {
  const { manager, server, kept } = world({ stored: "R0" });
  server.conflicts = 99;
  const done = manager.restore();
  await vi.runAllTimersAsync();
  await done;
  expect(manager.state()).toEqual({ status: "unavailable" });
  expect(kept.token).toBe("R0");
});

test("signing out ends the session on the server and here", async () => {
  const { manager, server, kept } = world();
  await manager.signIn(session);
  await manager.signOut();
  expect(server.ended).toBe(true);
  expect(manager.state()).toEqual({ status: "signedOut", because: "left" });
  expect(kept.token).toBeUndefined();
});

test("signing out without the server fails visibly", async () => {
  const { manager, server, kept } = world();
  await manager.signIn(session);
  server.up = false;
  await expect(manager.signOut()).rejects.toMatchObject({ code: "unreachable" });
  expect(manager.state().status).toBe("signedIn");
  expect(kept.token).toBe("R0");
});

test("signing out during a refresh: its answer doesn't sign in again", async () => {
  const { manager, server, kept } = world();
  await manager.signIn(session);
  vi.advanceTimersByTime(15 * 60_000);
  let open = () => {};
  server.gate = new Promise((resolve) => (open = resolve));
  const call = manager.request("GET", "/a").catch((e) => e);
  const out = manager.signOut();
  open();
  await out;
  await call;
  expect(server.calls.slice(0, 2)).toEqual(["/auth/refresh", expect.stringMatching(/logout|\/a/)]);
  expect(manager.state()).toEqual({ status: "signedOut", because: "left" });
  expect(kept.token).toBeUndefined();
});

test("a stream opens with a fresh token, and its errors are the API's", async () => {
  const calls: string[] = [];
  let status = 401;
  const fetch = async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/auth/refresh")) {
      return new Response(JSON.stringify({ access_token: "A1", refresh_token: "R1", expires_in_seconds: 900, user, account }));
    }
    const headers = init.headers as Record<string, string>;
    calls.push(`${path} ${headers.Authorization} ${headers.Accept}`);
    if (headers.Authorization === "Bearer A0" || status !== 200) {
      return new Response(JSON.stringify({ code: status === 401 ? "unauthorized" : "internal" }), { status });
    }
    return new Response("event: ping\ndata: {}\n\n", { headers: { "Content-Type": "text/event-stream" } });
  };
  const store = { load: async () => undefined, save: async () => undefined, clear: async () => undefined };
  const manager = createSessionManager(createApi({ baseUrl: "https://api.test", client: "mobile", streamFetch: fetch as typeof globalThis.fetch, fetch: fetch as typeof globalThis.fetch }), store);
  const open = () => manager.open("/s", new AbortController().signal);
  await expect(open()).rejects.toMatchObject({ code: "invalid_session" });
  await manager.signIn(session);

  const first = open();
  status = 200;
  expect(await new Response(await first).text()).toContain("ping");
  expect(calls).toEqual(["/s Bearer A0 text/event-stream", "/s Bearer A1 text/event-stream"]);
  status = 500;
  await expect(open()).rejects.toMatchObject({ code: "internal", status: 500 });
});
