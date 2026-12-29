import type { RefreshTokenStore } from "@aqua-eq8/client";
import * as SecureStore from "expo-secure-store";

const KEY = "aqua.refreshToken";
// Readable once the phone was unlocked, and never copied to another phone by a backup.
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

/** Keeps the refresh token in the iOS keychain or, encrypted, on Android. If that fails the user signs in next time. */
export const sessionStore: RefreshTokenStore = {
  load: async () => (await SecureStore.getItemAsync(KEY, options).catch(() => null)) ?? undefined,
  save: (token) => SecureStore.setItemAsync(KEY, token, options).catch(() => undefined),
  clear: () => SecureStore.deleteItemAsync(KEY, options).catch(() => undefined),
};
