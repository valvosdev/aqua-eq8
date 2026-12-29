import { createI18n } from "@aqua-eq8/client";
import { initReactI18next } from "react-i18next";

createI18n({ plugins: [initReactI18next], strict: true });

jest.mock("expo-secure-store", () => {
  const values = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
    getItemAsync: async (key: string) => values.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void values.set(key, value),
    deleteItemAsync: async (key: string) => void values.delete(key),
  };
});
