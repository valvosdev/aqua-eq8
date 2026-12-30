import type { Api } from "../api/client";
import { ApiError } from "../api/error";
import { logout, refreshSession, type Session } from "../api/session";

/**
 * Where the refresh token survives a restart. The web app can't see its token, so there it only remembers that a cookie
 * should exist. Failures are the store's own business: a session that can't be stored lasts until the app closes.
 */
export interface RefreshTokenStore {
  load: () => Promise<string | undefined>;
  save: (refreshToken: string) => Promise<void>;
  clear: () => Promise<void>;
}

export type SessionState =
  /** Just started: finding out whether someone is signed in. */
  | { status: "restoring" }
  /** Someone probably is, but the server doesn't answer. */
  | { status: "unavailable" }
  /** `ended`: the server ended the session. `left`: the user signed out. Neither: nobody was signed in. */
  | { status: "signedOut"; because?: "ended" | "left" }
  | { status: "signedIn"; session: Session };

export type SessionManager = ReturnType<typeof createSessionManager>;

/** Refresh this long before the access token expires. */
const MARGIN_MS = 30_000;
const CONFLICT_RETRIES = 3;

const isRefused = (error: unknown) => error instanceof ApiError && error.code === "invalid_session";

/** Keeps the user signed in: restores, refreshes and ends the session. There is one per app. */
export function createSessionManager(api: Api, store: RefreshTokenStore) {
  let state: SessionState = { status: "restoring" };
  let refreshToken: string | undefined;
  let expiresAt = 0;
  let refreshing: Promise<Session> | undefined;
  let restoring: Promise<void> | undefined;
  /** Counts sign-ins and sign-outs, so that an answer from before one is ignored. */
  let era = 0;
  const listeners = new Set<() => void>();

  function set(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function accept(session: Session) {
    refreshToken = session.refreshToken ?? "cookie";
    expiresAt = Date.now() + session.expiresInSeconds * 1000;
    const mine = era;
    await store.save(refreshToken);
    if (mine === era) set({ status: "signedIn", session });
  }

  async function forget(because: "ended" | "left") {
    era++;
    refreshToken = undefined;
    set({ status: "signedOut", because });
    await store.clear();
  }

  /** All callers share one refresh: a second one would send a token that was just replaced. */
  function refresh(): Promise<Session> {
    refreshing ??= refreshNow().finally(() => (refreshing = undefined));
    return refreshing;
  }

  async function refreshNow(): Promise<Session> {
    const mine = era;
    const ended = () => new ApiError("invalid_session", 401);
    for (let attempt = 1; ; attempt++) {
      if (refreshToken === undefined) throw ended();
      try {
        const session = await refreshSession(api, refreshToken);
        if (mine !== era) throw ended();
        await accept(session);
        return session;
      } catch (error) {
        if (mine !== era) throw ended();
        // Another tab was faster. Its answer replaced our cookie, so the next try works.
        if (error instanceof ApiError && error.code === "refresh_conflict" && attempt <= CONFLICT_RETRIES) {
          await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
          continue;
        }
        if (isRefused(error)) await forget("ended");
        throw error;
      }
    }
  }

  async function restoreNow() {
    set({ status: "restoring" });
    refreshToken ??= await store.load();
    if (refreshToken === undefined) return set({ status: "signedOut" });
    try {
      await refresh();
    } catch (error) {
      if (!isRefused(error)) set({ status: "unavailable" });
    }
  }

  /** Runs a call with an access token. It refreshes the token when needed, once. */
  async function withToken<T>(call: (accessToken: string) => Promise<T>): Promise<T> {
    if (state.status !== "signedIn") throw new ApiError("invalid_session", 401);
    let { session } = state;
    if (Date.now() >= expiresAt - MARGIN_MS) session = await refresh();
    try {
      return await call(session.accessToken);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      // Someone else may have refreshed while this call was under way.
      const current: SessionState = state;
      const changed = current.status === "signedIn" && current.session.accessToken !== session.accessToken;
      const next = changed ? current.session : await refresh();
      return call(next.accessToken);
    }
  }

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** Call it when the app starts, and to try again after `unavailable`. */
    restore(): Promise<void> {
      if (state.status === "signedIn" || state.status === "signedOut") return Promise.resolve();
      restoring ??= restoreNow().finally(() => (restoring = undefined));
      return restoring;
    },

    async signIn(session: Session) {
      era++;
      await accept(session);
    },

    /** Ends the session on the server first. If that fails it throws and the user stays signed in, and knows it. */
    async signOut() {
      await refreshing?.catch(() => undefined);
      if (refreshToken === undefined) return;
      await logout(api, refreshToken);
      await forget("left");
    },

    /** A call as the signed-in user. */
    request: <T>(method: string, path: string, body?: unknown): Promise<T> =>
      withToken((accessToken) => api.request<T>(method, path, body, accessToken)),

    /** A stream of events for the signed-in user. */
    open: (path: string, signal: AbortSignal) => withToken((accessToken) => api.open(path, signal, accessToken)),
  };
}
