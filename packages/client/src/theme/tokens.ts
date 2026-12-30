// Colours, spacing and type sizes for both apps. The web app turns them into CSS variables (web/vite.config.ts).

export interface Colors {
  background: string;
  surface: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  /** Water is running. Never the only sign of it: always with a word or an icon. */
  water: string;
  danger: string;
  onDanger: string;
}

export const colors: { light: Colors; dark: Colors } = {
  light: {
    background: "#f4f6f5",
    surface: "#ffffff",
    border: "#c9d3ce",
    text: "#1d2a24",
    textMuted: "#53625b",
    primary: "#0b6b57",
    onPrimary: "#ffffff",
    water: "#0b5fa5",
    danger: "#b3261e",
    onDanger: "#ffffff",
  },
  dark: {
    background: "#101614",
    surface: "#19221e",
    border: "#394640",
    text: "#e6eeea",
    textMuted: "#a3b3ab",
    primary: "#5fd0ae",
    onPrimary: "#06251c",
    water: "#8cc4f5",
    danger: "#ffb4ab",
    onDanger: "#3d0a07",
  },
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 8, md: 12 } as const;
export const fontSize = { sm: 14, md: 16, lg: 20, xl: 28 } as const;
/** Smallest side of anything that can be tapped. */
export const touchTarget = 44;
