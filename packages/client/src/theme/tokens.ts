// Colours, spacing and type sizes for both apps. The web app turns them into CSS variables (web/vite.config.ts).

export interface Colors {
  background: string;
  /** Fields, dialogs and messages. */
  surface: string;
  /** Cards of zones, and strips. */
  soft: string;
  border: string;
  /** Around something to type in: strong enough to find it. */
  fieldBorder: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  /** Water is running. Never the only sign of it: always with a word or an icon. */
  water: string;
  waterSoft: string;
  /** The dot in the bar at the top. Yellow is too light to be seen alone, so it has a darker edge. */
  online: string;
  warning: string;
  warningEdge: string;
  alarm: string;
  danger: string;
  onDanger: string;
  /** The main menu. */
  menu: string;
  onMenu: string;
  /** Where the user is, in the main menu. */
  menuActive: string;
  onMenuActive: string;
}

export const colors: { light: Colors; dark: Colors } = {
  light: {
    background: "#f8f7f3",
    surface: "#ffffff",
    soft: "#f2efe8",
    border: "#dedad0",
    fieldBorder: "#8b918c",
    text: "#1f2421",
    textMuted: "#5a605c",
    primary: "#25533c",
    onPrimary: "#ffffff",
    water: "#1a6bb0",
    waterSoft: "#e8f4fa",
    online: "#2f9455",
    warning: "#f5c518",
    warningEdge: "#a07400",
    alarm: "#d92d20",
    danger: "#c62b29",
    onDanger: "#ffffff",
    menu: "#1b2a21",
    onMenu: "#ffffff",
    menuActive: "#d3e67a",
    onMenuActive: "#1b2a21",
  },
  dark: {
    background: "#14211b",
    surface: "#1b2b23",
    soft: "#1f3128",
    border: "#36493f",
    fieldBorder: "#748a7d",
    text: "#edefeb",
    textMuted: "#a9b9af",
    primary: "#9bd0b1",
    onPrimary: "#10281c",
    water: "#86bff5",
    waterSoft: "#17344a",
    online: "#5fc987",
    warning: "#f5c518",
    warningEdge: "#f5c518",
    alarm: "#ff5c50",
    danger: "#ffb4ab",
    onDanger: "#3d0a07",
    menu: "#2b4035",
    onMenu: "#edefeb",
    menuActive: "#d3e67a",
    onMenuActive: "#1b2a21",
  },
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 10, md: 12 } as const;
export const fontSize = { sm: 14, md: 16, lg: 20, xl: 28, brand: 34 } as const;
/** Smallest side of anything that can be tapped. */
export const touchTarget = 44;
