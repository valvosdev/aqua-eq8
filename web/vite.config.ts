import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { tokensCss } from "./tokensCss.ts";

export default defineConfig({
  plugins: [react(), tokensCss()],
  // The API allows exactly this address (AQUA_PUBLIC_APP_URL), so don't move to another port silently.
  server: { port: 5173, strictPort: true },
  test: { environment: "jsdom", setupFiles: "./src/test/setup.ts" },
});
