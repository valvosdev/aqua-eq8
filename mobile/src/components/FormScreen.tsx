import { spacing } from "@aqua-eq8/client";
import { useEffect, useRef, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ABOVE_MENU } from "./MainMenu";
import { TopBar } from "./TopBar";

interface Props {
  /** For signed-in users: the name in the bar at the top. The main menu is then below the screen. */
  title?: string;
  /** Set while the last field has the focus: the phone itself scrolls only to the field, not to its message and the button. */
  showEnd?: boolean;
  children: ReactNode;
}

/** A screen with fields. It scrolls, so the button can be reached while the keyboard is open. */
export function FormScreen({ title, showEnd = false, children }: Props) {
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (!showEnd) return;
    const toEnd = () => scroll.current?.scrollToEnd();
    toEnd(); // the keyboard may be open already
    const opened = Keyboard.addListener("keyboardDidShow", toEnd);
    return () => opened.remove();
  }, [showEnd]);

  return (
    // `padding` on both platforms: Android draws behind the keyboard and doesn't shrink the window either.
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <SafeAreaView style={styles.screen} edges={title ? ABOVE_MENU : undefined}>
        {title && <TopBar title={title} />}
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: spacing.md, padding: spacing.lg },
});
