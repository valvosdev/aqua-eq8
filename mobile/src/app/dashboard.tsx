import { errorText, spacing, useAuth } from "@aqua-eq8/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../components/Button";
import { Text } from "../components/Text";

/** Where signed-in users land. The dashboard itself is US-04. */
export default function DashboardScreen() {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  if (!session) return null;

  async function leave() {
    setLeaving(true);
    setFailure(undefined);
    try {
      await signOut();
    } catch (error) {
      setFailure(error);
      setLeaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text color="primary" bold>
          {t("app.name")}
        </Text>
        <Text size="xl" bold accessibilityRole="header">
          {t("home.welcome", { name: session.user.name })}
        </Text>
        <Text>{t("home.signedInAs", { email: session.user.email })}</Text>
        {failure !== undefined && (
          <Text color="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {errorText(t, failure)}
          </Text>
        )}
        <Button
          kind="secondary"
          label={leaving ? t("home.signingOut") : t("home.signOut")}
          busy={leaving}
          onPress={() => void leave()}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: spacing.md, padding: spacing.lg },
});
