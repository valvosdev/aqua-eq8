import { spacing } from "@aqua-eq8/client";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ABOVE_MENU } from "./MainMenu";
import { TopBar } from "./TopBar";

/** A screen between the bar at the top and the main menu. One with fields uses `FormScreen`. */
export function MenuScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={ABOVE_MENU}>
      <TopBar title={title} />
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: spacing.md, padding: spacing.md },
});
