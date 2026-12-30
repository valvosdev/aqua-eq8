import type { PendingSignUp, PendingStorage } from "@aqua-eq8/client";

const KEY = "aqua.pendingSignUp";

/**
 * Keeps an unfinished sign-up for this tab, so that a reload stays on the code screen. Without the emailed code it can't
 * sign anyone in, and it ends with the tab. A browser that refuses storage only loses the reload.
 */
export const pendingStorage: PendingStorage = {
  load() {
    try {
      const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<PendingSignUp> | null;
      return typeof value?.verificationToken === "string" && typeof value.email === "string" ? (value as PendingSignUp) : undefined;
    } catch {
      return undefined;
    }
  },
  save(pending) {
    try {
      if (pending) sessionStorage.setItem(KEY, JSON.stringify(pending));
      else sessionStorage.removeItem(KEY);
    } catch {
      // Storage is blocked or full.
    }
  },
};
