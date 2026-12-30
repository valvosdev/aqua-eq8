import Constants from "expo-constants";

/**
 * The API's address comes from the build profile (eas.json). While developing it is the computer that serves the app, which
 * a simulator, an emulator and a phone on the same network can all reach.
 */
export function apiUrl(): string {
  const fromProfile = process.env.EXPO_PUBLIC_API_URL;
  if (fromProfile) return fromProfile;
  const host = Constants.expoConfig?.hostUri?.replace(/:\d+(\/.*)?$/, "");
  return `http://${host || "localhost"}:4020`;
}
