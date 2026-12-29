import type { RefreshTokenStore } from "@aqua-eq8/client";

const KEY = "aqua.session";

/**
 * Remembers that this browser has a session. The token itself is in a cookie that scripts can't read. Without this mark a
 * visitor who never signed in would have to wait for the server to say so.
 */
export const sessionStore: RefreshTokenStore = {
  async load() {
    try {
      return localStorage.getItem(KEY) ?? undefined;
    } catch {
      return "cookie"; // storage is blocked: ask the server
    }
  },
  async save(mark) {
    try {
      localStorage.setItem(KEY, mark);
    } catch {
      // Storage is blocked or full.
    }
  },
  async clear() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Storage is blocked.
    }
  },
};
