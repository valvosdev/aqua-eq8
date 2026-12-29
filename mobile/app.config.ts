import type { ExpoConfig } from "expo/config";

// Development, preview and production can be installed side by side, so each has its own id. The production id can never
// change after the first store release.
const profiles = {
  development: { name: "Aqua:eq8 Dev", id: "dev.valvos.aqua.dev", scheme: "aquaeq8-dev" },
  preview: { name: "Aqua:eq8 Preview", id: "dev.valvos.aqua.preview", scheme: "aquaeq8-preview" },
  production: { name: "Aqua:eq8", id: "dev.valvos.aqua", scheme: "aquaeq8" },
};

// Both are set per build profile in eas.json.
const profileName = process.env.AQUA_PROFILE ?? "development";
const apiUrl = process.env.EXPO_PUBLIC_API_URL;

const profile = profiles[profileName as keyof typeof profiles];
if (!profile) throw new Error(`Unknown AQUA_PROFILE: ${profileName}`);
if (profileName !== "development" && !apiUrl?.startsWith("https://")) {
  throw new Error(`EXPO_PUBLIC_API_URL must be an https address for ${profileName}`);
}

const config: ExpoConfig = {
  name: profile.name,
  slug: "aqua-eq8",
  version: "0.1.0",
  scheme: profile.scheme,
  platforms: ["ios", "android"], // the web app is in web/
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  ios: { bundleIdentifier: profile.id, supportsTablet: true },
  android: { package: profile.id },
  plugins: [
    "expo-router",
    "expo-secure-store", // keeps the refresh token out of Android backups
    ["expo-splash-screen", { backgroundColor: "#f4f6f5", dark: { backgroundColor: "#101614" } }],
  ],
};

export default config;
