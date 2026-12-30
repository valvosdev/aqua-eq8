import type { Plugin } from "vite";
import { colors, fontSize, radius, spacing, touchTarget, type Colors } from "../packages/client/src/theme/tokens.ts";

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const colorLines = (set: Colors) => Object.entries(set).map(([name, value]) => `--color-${kebab(name)}:${value};`).join("");
const sizeLines = (prefix: string, set: Record<string, number>) =>
  // rem, so that text and layout follow the browser's font size
  Object.entries(set).map(([name, px]) => `--${prefix}-${name}:${px / 16}rem;`).join("");

export const css =
  `:root{color-scheme:light dark;${colorLines(colors.light)}${sizeLines("space", spacing)}${sizeLines("radius", radius)}` +
  `${sizeLines("font", fontSize)}--touch-target:${touchTarget}px;}` +
  `@media (prefers-color-scheme:dark){:root{${colorLines(colors.dark)}}}`;

/** Serves the shared design tokens as CSS variables under `virtual:tokens.css`. */
export function tokensCss(): Plugin {
  const id = "virtual:tokens.css";
  return {
    name: "aqua-tokens",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load: (source) => (source === `\0${id}` ? css : undefined),
  };
}
