import { spacing, useAuth } from "@aqua-eq8/client";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../../components/Button";
import { Failure } from "../../components/Failure";
import { Text } from "../../components/Text";

/** Who is signed in, and the way out. */
export default function AccountScreen() {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const router = useRouter();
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
        <Button kind="link" label={t("common.back")} onPress={() => router.dismissTo("/dashboard")} />
        <Text size="xl" bold accessibilityRole="header">
          {t("account.title")}
        </Text>
        <Text>{session.user.name}</Text>
        <Text>{t("account.signedInAs", { email: session.user.email })}</Text>
        <Failure error={failure} />
        <Button
          kind="secondary"
          label={leaving ? t("account.signingOut") : t("account.signOut")}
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
