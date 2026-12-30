import { Stack } from "expo-router";
import { useTheme } from "../../../theme/useTheme";

/** So that "back" leads to the first page of this tab, wherever the user came from. */
export const unstable_settings = { anchor: "index" };

export default function SchedulesLayout() {
  const theme = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }} />;
}
