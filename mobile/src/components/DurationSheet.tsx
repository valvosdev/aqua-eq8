import { DEFAULT_DURATION_MINUTES, DURATIONS_MINUTES, radius, spacing, touchTarget } from "@aqua-eq8/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "../theme/useTheme";
import { Button } from "./Button";
import { Text } from "./Text";

interface Props {
  zone: string;
  onStart: (minutes: number) => void;
  onClose: () => void;
}

/** Asks how long a zone should run. */
export function DurationSheet({ zone, onStart, onClose }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [minutes, setMinutes] = useState<number>(DEFAULT_DURATION_MINUTES);
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={styles.screen} accessibilityViewIsModal>
        {/* A tap beside the sheet closes it. Screen readers use "Cancel". */}
        <Pressable style={styles.backdrop} onPress={onClose} accessible={false} importantForAccessibility="no" />
        <SafeAreaView edges={["bottom"]} style={[styles.sheet, { backgroundColor: theme.surface }]}>
          <View style={styles.content}>
            <Text size="lg" bold accessibilityRole="header">
              {t("duration.title", { zone })}
            </Text>
            <Text>{t("duration.question")}</Text>
            <View style={styles.choices} accessibilityRole="radiogroup">
              {DURATIONS_MINUTES.map((each) => {
                const chosen = each === minutes;
                return (
                  <Pressable
                    key={each}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: chosen }}
                    onPress={() => setMinutes(each)}
                    style={[styles.choice, { borderColor: chosen ? theme.primary : theme.border, backgroundColor: chosen ? theme.primary : theme.surface }]}
                  >
                    <Text bold color={chosen ? "onPrimary" : "text"}>
                      {t("duration.minutes", { minutes: each })}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.actions}>
              <Button
                label={t("duration.start")}
                onPress={() => {
                  onClose();
                  onStart(minutes);
                }}
              />
              <Button kind="secondary" label={t("duration.cancel")} onPress={onClose} />
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0, 0, 0, 0.5)" },
  sheet: { borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
  content: { gap: spacing.md, padding: spacing.lg },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  choice: { justifyContent: "center", minHeight: touchTarget, paddingHorizontal: spacing.md, borderWidth: 1, borderRadius: radius.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
