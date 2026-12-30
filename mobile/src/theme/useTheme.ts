import { colors, type Colors } from "@aqua-eq8/client";
import { useColorScheme } from "react-native";

/** The colours for the phone's light or dark setting. */
export function useTheme(): Colors {
  return colors[useColorScheme() === "dark" ? "dark" : "light"];
}
