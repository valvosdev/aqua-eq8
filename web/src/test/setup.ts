import "@testing-library/jest-dom/vitest";
import { createI18n } from "@aqua-eq8/client";
import { cleanup } from "@testing-library/react";
import { initReactI18next } from "react-i18next";
import { afterEach, vi } from "vitest";

createI18n({ plugins: [initReactI18next], strict: true });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
