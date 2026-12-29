import { createInstance, type i18n, type Module } from "i18next";
import en from "./en.json";

/** One entry per language. English is the reference: the others must have the same keys. */
export const resources = { en: { translation: en } };

declare module "i18next" {
  interface CustomTypeOptions {
    // Makes an unknown key a type error.
    resources: { translation: typeof en };
  }
}

/**
 * Sets up translations. The app passes its React binding as a plugin. With `strict`, used in tests, a missing key throws
 * instead of showing the key.
 */
export function createI18n({ plugins = [], strict = false }: { plugins?: Module[]; strict?: boolean } = {}): i18n {
  const instance = createInstance();
  for (const plugin of plugins) instance.use(plugin);
  void instance.init({
    resources,
    lng: "en",
    fallbackLng: "en",
    initAsync: false,
    interpolation: { escapeValue: false }, // React escapes
    saveMissing: strict,
    missingKeyHandler: strict
      ? (_languages, _namespace, key) => {
          throw new Error(`Missing translation: ${key}`);
        }
      : false,
  });
  return instance;
}
