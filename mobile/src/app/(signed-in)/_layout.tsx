import { GardenProvider } from "@aqua-eq8/client";
import { Tabs } from "expo-router";
import { MainMenu } from "../../components/MainMenu";
import { useTheme } from "../../theme/useTheme";
import { useVisible } from "../../useVisible";

/** Where signing in leads. Without it, that is the first screen by alphabet. */
export const unstable_settings = { anchor: "dashboard" };

/** The main menu stays below every screen for signed-in users. */
export default function SignedInLayout() {
  const theme = useTheme();
  return (
    <GardenProvider visible={useVisible()}>
      <Tabs backBehavior="initialRoute" tabBar={(props) => <MainMenu {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: theme.background } }}>
        <Tabs.Screen name="dashboard" />
        <Tabs.Screen name="garden" />
        <Tabs.Screen name="schedules" />
        <Tabs.Screen name="profile" />
      </Tabs>
    </GardenProvider>
  );
}
