import { GardenProvider } from "@aqua-eq8/client";
import { Stack } from "expo-router";
import { useTheme } from "../../theme/useTheme";

/** Where signing in leads. Without it, that is the first screen by alphabet. */
export const unstable_settings = { initialRouteName: "dashboard" };

export default function SignedInLayout() {
  const theme = useTheme();
  return (
    <GardenProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }} />
    </GardenProvider>
  );
}
