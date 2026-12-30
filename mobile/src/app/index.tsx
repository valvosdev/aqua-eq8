import { spacing, useAuth } from "@aqua-eq8/client";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "../api";
import { Button } from "../components/Button";
import { Message } from "../components/Message";
import { Text } from "../components/Text";

export default function StartScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { state } = useAuth();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api.health().then(() => true),
    retry: false,
    networkMode: "always", // a server on the local network answers without internet
  });

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text color="primary" bold>
          {t("app.name")}
        </Text>
        <Text size="xl" bold accessibilityRole="header">
          {t("start.title")}
        </Text>
        {state.status === "signedOut" && state.because === "ended" && <Text>{t("signIn.sessionEnded")}</Text>}
        <Text>{t("start.body")}</Text>
        <Button label={t("start.signIn")} onPress={() => router.push("/sign-in")} />
        <Button kind="secondary" label={t("start.createAccount")} onPress={() => router.push("/sign-up")} />
        {health.isError ? (
          <Message
            title={t("connection.failedTitle")}
            body={t("connection.failedBody")}
            action={{ label: t("connection.retry"), busy: health.isFetching, run: () => void health.refetch() }}
          />
        ) : (
          <Text color="textMuted" accessibilityLiveRegion="polite">
            {health.isPending ? t("connection.checking") : t("start.connected")}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: spacing.md, padding: spacing.lg },
});
